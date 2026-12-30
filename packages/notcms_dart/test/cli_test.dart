import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:notcms/src/cli.dart';
import 'package:test/test.dart';

import 'fixtures/schema_response.dart';

void main() {
  late Directory directory;
  late StringBuffer out;
  late StringBuffer err;
  late List<http.Request> requests;

  setUp(() {
    directory = Directory.systemTemp.createTempSync('notcms_cli_test');
    out = StringBuffer();
    err = StringBuffer();
    requests = [];
  });
  tearDown(() => directory.deleteSync(recursive: true));

  const credentials = {
    'NOTCMS_SECRET_KEY': 'ncsec_test',
    'NOTCMS_WORKSPACE_ID': 'ws',
  };

  Future<int> run(
    List<String> arguments, {
    Map<String, String> environment = credentials,
    http.Response Function()? respond,
  }) {
    return runCli(
      arguments,
      environment: environment,
      workingDirectory: directory.path,
      out: out,
      err: err,
      httpClient: MockClient((request) async {
        requests.add(request);
        return respond?.call() ??
            http.Response.bytes(utf8.encode(jsonEncode(schemaResponse)), 200);
      }),
    );
  }

  File file(String path) => File('${directory.path}/$path');
  final fixture = File('test/fixtures/schema.g.dart').readAsStringSync();

  test('pull writes the generated client', () async {
    expect(await run(['pull']), 0);

    final request = requests.single;
    expect(
      request.url.toString(),
      'https://api.notcms.com/v1/ws/ws/schema?include=options',
    );
    expect(request.headers['Authorization'], 'Bearer ncsec_test');
    expect(file('lib/notcms/schema.dart').readAsStringSync(), fixture);
    expect(
      out.toString(),
      contains('Wrote lib/notcms/schema.dart (3 databases)'),
    );
    // Properties left out are reported, never dropped silently.
    expect(err.toString(), contains('"blog"."location" (place)'));
    expect(err.toString(), contains('"blog"."future" (some_new_type)'));
  });

  test('pull writes to --output', () async {
    expect(await run(['pull', '--output', 'lib/cms.dart']), 0);
    expect(file('lib/cms.dart').existsSync(), isTrue);
    expect(await run(['pull', '-o', 'lib/a.dart']), 0);
    expect(await run(['pull', '--output=lib/b.dart']), 0);
    expect(file('lib/a.dart').existsSync(), isTrue);
    expect(file('lib/b.dart').existsSync(), isTrue);
  });

  test('pull --check passes when the file is up to date', () async {
    await run(['pull']);
    expect(await run(['pull', '--check']), 0);
    expect(out.toString(), contains('is up to date'));
  });

  test('pull --check ignores reformatting', () async {
    await run(['pull']);
    final target = file('lib/notcms/schema.dart');
    target.writeAsStringSync(
      target.readAsStringSync().replaceAll(' = client', ' =\n      client'),
    );
    expect(await run(['pull', '--check']), 0);
  });

  test('pull --check fails without writing a missing file', () async {
    expect(await run(['pull', '--check']), 1);
    expect(err.toString(), contains('does not exist'));
    expect(file('lib/notcms/schema.dart').existsSync(), isFalse);
  });

  test('pull --check fails without rewriting a stale file', () async {
    Directory('${directory.path}/lib/notcms').createSync(recursive: true);
    file('lib/notcms/schema.dart').writeAsStringSync('// old');
    expect(await run(['pull', '--check']), 1);
    expect(err.toString(), contains('out of date'));
    expect(file('lib/notcms/schema.dart').readAsStringSync(), '// old');
  });

  test('reads credentials from env files, and the environment wins', () async {
    file('.env').writeAsStringSync(
      'NOTCMS_SECRET_KEY=from-env\nNOTCMS_WORKSPACE_ID=ws-env\n',
    );
    file('.env.local').writeAsStringSync('NOTCMS_SECRET_KEY="from-local"\n');
    expect(await run(['pull'], environment: {}), 0);
    expect(requests.last.headers['Authorization'], 'Bearer from-local');
    expect(requests.last.url.path, '/v1/ws/ws-env/schema');

    expect(
      await run(['pull'], environment: {'NOTCMS_SECRET_KEY': 'from-process'}),
      0,
    );
    expect(requests.last.headers['Authorization'], 'Bearer from-process');
  });

  test('reads the files named with --env and reports a missing one', () async {
    file('custom.env').writeAsStringSync(
      'NOTCMS_SECRET_KEY=custom\nNOTCMS_WORKSPACE_ID=ws-custom\n',
    );
    expect(await run(['pull', '--env', 'custom.env'], environment: {}), 0);
    expect(requests.last.headers['Authorization'], 'Bearer custom');

    expect(await run(['pull', '--env', 'missing.env'], environment: {}), 1);
    expect(err.toString(), contains('Env file not found: missing.env'));
  });

  test('fails without credentials and does not print the key', () async {
    expect(
      await run(['pull'], environment: {'NOTCMS_SECRET_KEY': 'ncsec_hidden'}),
      1,
    );
    expect(requests, isEmpty);
    expect(err.toString(), contains('NOTCMS_WORKSPACE_ID: (not set)'));
    expect(err.toString(), contains('NOTCMS_SECRET_KEY:   (set)'));
    expect(err.toString(), isNot(contains('ncsec_hidden')));
  });

  test('explains an API error', () async {
    expect(
      await run(['pull'], respond: () => http.Response('Unauthorized', 401)),
      1,
    );
    expect(err.toString(), contains('401 Unauthorized'));
    expect(err.toString(), contains('NOTCMS_SECRET_KEY was not accepted'));
    expect(file('lib/notcms/schema.dart').existsSync(), isFalse);
  });

  test('explains a response it cannot read', () async {
    expect(await run(['pull'], respond: () => http.Response('{}', 200)), 1);
    expect(err.toString(), contains('cannot read the response'));
  });

  test('uses NOTCMS_API_HOST', () async {
    await run(
      ['pull'],
      environment: {
        ...credentials,
        'NOTCMS_API_HOST': 'http://localhost:8787/v1',
      },
    );
    expect(
      requests.single.url.toString(),
      'http://localhost:8787/v1/ws/ws/schema?include=options',
    );
  });

  test('prints usage for help, no command, and bad arguments', () async {
    expect(await run(['--help']), 0);
    expect(await run([]), 0);
    expect(out.toString(), contains('Usage: dart run notcms pull'));
    expect(await run(['push']), 64);
    expect(err.toString(), contains('Unknown command: push'));
    expect(await run(['pull', '--nope']), 64);
    expect(await run(['pull', '--output']), 64);
    expect(requests, isEmpty);
  });

  test('parseEnvFile reads quotes, export and comments', () {
    expect(
      parseEnvFile('''
# comment
A=1
export B="two words"
C='single' # trailing
D=plain # trailing comment
E=
not a line
'''),
      {'A': '1', 'B': 'two words', 'C': 'single', 'D': 'plain', 'E': ''},
    );
  });
}
