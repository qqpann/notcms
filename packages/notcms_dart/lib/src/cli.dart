import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'codegen.dart';
import 'schema.dart';

const _defaultOutput = 'lib/notcms/schema.dart';
const _defaultEnvFiles = ['.env', '.env.local'];
const _defaultApiHost = 'https://api.notcms.com/v1';

const _usage = '''
Generate a typed NotCMS client for Dart from your Notion databases.

Usage: dart run notcms pull [options]

Options:
  -o, --output <PATH>  File to write (default: $_defaultOutput)
      --check          Exit with 1 when the file is missing or out of date,
                       without writing (for CI)
  -e, --env <PATHS>    Comma-separated env files (default: .env,.env.local)
  -h, --help           Show this help

Credentials:
  NOTCMS_SECRET_KEY and NOTCMS_WORKSPACE_ID are read from the environment or
  the env files. Create a secret under Workspace Secrets in
  https://dash.notcms.com/.
''';

/// Parse `KEY=VALUE` lines. Supports `export`, comments and quoted values.
Map<String, String> parseEnvFile(String source) {
  final values = <String, String>{};
  final line = RegExp(
    r'^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$',
  );
  for (final raw in const LineSplitter().convert(source)) {
    final match = line.firstMatch(raw);
    if (match == null) continue;
    var value = match[2]!.trim();
    final quoted = RegExp('^(["\'])(.*)\\1').firstMatch(value);
    if (quoted != null) {
      value = quoted[2]!;
    } else {
      value = value.replaceFirst(RegExp(r'\s+#.*$'), '');
    }
    values[match[1]!] = value;
  }
  return values;
}

class _UsageError implements Exception {
  _UsageError(this.message);
  final String message;
}

/// Run the `notcms` command and return its exit code. [environment],
/// [httpClient] and [workingDirectory] are replaced in tests.
Future<int> runCli(
  List<String> arguments, {
  Map<String, String>? environment,
  http.Client? httpClient,
  String? workingDirectory,
  StringSink? out,
  StringSink? err,
}) async {
  out ??= stdout;
  err ??= stderr;
  final client = httpClient ?? http.Client();
  try {
    return await _run(
      arguments,
      environment ?? Platform.environment,
      client,
      workingDirectory ?? Directory.current.path,
      out,
      err,
    );
  } on _UsageError catch (error) {
    err
      ..writeln(error.message)
      ..writeln()
      ..write(_usage);
    return 64;
  } finally {
    if (httpClient == null) client.close();
  }
}

Future<int> _run(
  List<String> arguments,
  Map<String, String> environment,
  http.Client client,
  String workingDirectory,
  StringSink out,
  StringSink err,
) async {
  var output = _defaultOutput;
  List<String>? envFiles;
  var check = false;
  String? command;

  final args = [...arguments];
  String value(String option) {
    if (args.isEmpty) throw _UsageError('$option needs a value.');
    return args.removeAt(0);
  }

  while (args.isNotEmpty) {
    final arg = args.removeAt(0);
    switch (arg) {
      case '-h' || '--help':
        out.write(_usage);
        return 0;
      case '--check':
        check = true;
      case '-o' || '--output':
        output = value(arg);
      case '-e' || '--env':
        envFiles = value(arg).split(',');
      case _ when arg.startsWith('--output='):
        output = arg.substring('--output='.length);
      case _ when arg.startsWith('--env='):
        envFiles = arg.substring('--env='.length).split(',');
      case _ when arg.startsWith('-'):
        throw _UsageError('Unknown option: $arg');
      case _ when command == null:
        command = arg;
      default:
        throw _UsageError('Unexpected argument: $arg');
    }
  }
  if (command == null) {
    out.write(_usage);
    return 0;
  }
  if (command != 'pull') throw _UsageError('Unknown command: $command');

  File resolve(String path) =>
      File.fromUri(Directory(workingDirectory).uri.resolve(path));

  // The process environment wins over the files, and later files over
  // earlier ones. A default file may be missing; a file named with --env
  // may not.
  final variables = <String, String>{};
  for (final path in envFiles ?? _defaultEnvFiles) {
    final file = resolve(path);
    if (file.existsSync()) {
      variables.addAll(parseEnvFile(file.readAsStringSync()));
    } else if (envFiles != null) {
      err.writeln('Env file not found: $path');
      return 1;
    }
  }
  variables.addAll(environment);

  final secretKey = variables['NOTCMS_SECRET_KEY']?.trim() ?? '';
  final workspaceId = variables['NOTCMS_WORKSPACE_ID']?.trim() ?? '';
  if (secretKey.isEmpty || workspaceId.isEmpty) {
    err.writeln('''
Both NOTCMS_SECRET_KEY and NOTCMS_WORKSPACE_ID must be set.

Got:
  NOTCMS_WORKSPACE_ID: ${workspaceId.isEmpty ? '(not set)' : workspaceId}
  NOTCMS_SECRET_KEY:   ${secretKey.isEmpty ? '(not set)' : '(set)'}

Suggested action:
  Copy them from https://dash.notcms.com/ into .env or .env.local,
  then run the command again. For another file, pass it with --env <PATH>.''');
    return 1;
  }

  final apiHost = Uri.parse(
    variables['NOTCMS_API_HOST']?.trim() ?? _defaultApiHost,
  );
  final url = apiHost.replace(
    pathSegments: [
      ...apiHost.pathSegments.where((segment) => segment.isNotEmpty),
      'ws',
      workspaceId,
      'schema',
    ],
    queryParameters: {'include': 'options'},
  );

  final http.Response response;
  try {
    response = await client.get(
      url,
      headers: {'Authorization': 'Bearer $secretKey'},
    );
  } catch (error) {
    err.writeln(
      '''
Failed to fetch schema from NotCMS: could not reach $apiHost.

Got:
  $error

Suggested action:
  Check your internet connection and proxy settings, then run the command again.''',
    );
    return 1;
  }
  final body = utf8.decode(response.bodyBytes, allowMalformed: true);
  if (response.statusCode != 200) {
    final detail = body.trim().split('\n').first;
    err.writeln('''
Failed to fetch schema from NotCMS: the API returned an error.

Got:
  ${response.statusCode} ${detail.length > 120 ? '${detail.substring(0, 117)}...' : detail}

Suggested action:
  ${_suggestedAction(response.statusCode)}''');
    return 1;
  }

  final WorkspaceSchema schema;
  try {
    schema = parseSchemaResponse(jsonDecode(body));
  } on FormatException {
    err.writeln(
      '''
Failed to fetch schema from NotCMS: this version of notcms cannot read the response.

Suggested action:
  Update the notcms package to the latest version, then run the command again.''',
    );
    return 1;
  }

  for (final property in schema.unsupportedProperties) {
    err.writeln(
      'Skipped "${property.database}"."${property.property}" '
      '(${property.type}): '
      '${property.undelivered ? 'NotCMS does not deliver this type yet.' : 'this version of notcms does not know this type; a newer version may.'}',
    );
  }

  final source = generateSchemaSource(schema);
  final file = resolve(output);
  final existing = file.existsSync() ? file.readAsStringSync() : null;

  // `dart format` may rewrap the file in projects whose language version
  // predates `// dart format off`, so compare without whitespace.
  String normalized(String text) => text.replaceAll(RegExp(r'\s+'), '');
  final upToDate =
      existing != null && normalized(existing) == normalized(source);

  if (check) {
    if (upToDate) {
      out.writeln('$output is up to date.');
      return 0;
    }
    err.writeln(
      existing == null
          ? '$output does not exist. Run `dart run notcms pull`.'
          : '$output is out of date. Run `dart run notcms pull` and commit '
              'the result.',
    );
    return 1;
  }

  if (!upToDate) {
    file.parent.createSync(recursive: true);
    file.writeAsStringSync(source);
  }
  final count = schema.databases.length;
  out.writeln(
    upToDate
        ? '$output is already up to date.'
        : 'Wrote $output ($count database${count == 1 ? '' : 's'}).',
  );
  return 0;
}

String _suggestedAction(int status) => switch (status) {
  401 =>
    'NOTCMS_SECRET_KEY was not accepted. It may have been deleted in '
        'the dashboard. Create a new secret and try again.',
  403 =>
    'NOTCMS_SECRET_KEY belongs to a different workspace than '
        'NOTCMS_WORKSPACE_ID. Use both values from the same workspace.',
  404 => 'Check NOTCMS_WORKSPACE_ID.',
  429 => 'Too many requests. Wait a minute, then try again.',
  >= 500 => 'NotCMS could not respond. Try again in a few minutes.',
  _ => 'Check NOTCMS_SECRET_KEY and NOTCMS_WORKSPACE_ID, then try again.',
};
