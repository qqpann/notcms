import 'dart:convert';

import 'package:http/http.dart' as http;

import 'page.dart';
import 'result.dart';

const _defaultApiHost = 'https://api.notcms.com/v1';

/// The order of a `list` or `getFirst` query: one scalar property, ascending
/// or descending. Array properties (multi_select, files, people, relation)
/// cannot be sorted. Empty values always come last.
class NotCMSSort {
  const NotCMSSort.asc(this.property) : direction = 'asc';
  const NotCMSSort.desc(this.property) : direction = 'desc';

  final String property;

  /// `asc` or `desc`.
  final String direction;

  Map<String, String> toJson() => {property: direction};
}

/// A NotCMS workspace.
///
/// ```dart
/// final client = NotCMSClient(secretKey: '...', workspaceId: '...');
/// final result = await client.database('nids_...').list();
/// ```
///
/// The secret key can read every database registered in the workspace,
/// including unpublished pages. An app that ships the key to users' devices
/// exposes it; see the package README.
class NotCMSClient {
  /// [secretKey] and [workspaceId] default to the `NOTCMS_SECRET_KEY` and
  /// `NOTCMS_WORKSPACE_ID` compile-time variables
  /// (`--dart-define=NOTCMS_SECRET_KEY=...`).
  ///
  /// [httpClient] is not closed by [close] when you pass it. [apiHost]
  /// defaults to the `NOTCMS_API_HOST` compile-time variable, or the
  /// production API.
  NotCMSClient({
    String? secretKey,
    String? workspaceId,
    String? apiHost,
    http.Client? httpClient,
  }) : _secretKey = _required(
         secretKey,
         const String.fromEnvironment('NOTCMS_SECRET_KEY'),
         'secretKey',
         'NOTCMS_SECRET_KEY',
       ),
       workspaceId = _required(
         workspaceId,
         const String.fromEnvironment('NOTCMS_WORKSPACE_ID'),
         'workspaceId',
         'NOTCMS_WORKSPACE_ID',
       ),
       _apiHost = Uri.parse(
         apiHost ??
             const String.fromEnvironment(
               'NOTCMS_API_HOST',
               defaultValue: _defaultApiHost,
             ),
       ),
       _httpClient = httpClient ?? http.Client(),
       _ownsHttpClient = httpClient == null;

  final String _secretKey;
  final String workspaceId;
  final Uri _apiHost;
  final http.Client _httpClient;
  final bool _ownsHttpClient;

  static String _required(
    String? value,
    String fromEnvironment,
    String name,
    String variable,
  ) {
    final resolved = (value ?? fromEnvironment).trim();
    if (resolved.isEmpty) {
      throw ArgumentError(
        '$name is required. Pass $name to NotCMSClient(), or build with '
        '--dart-define=$variable=<value>.',
      );
    }
    return resolved;
  }

  /// The database with [databaseId] (the `id` in the workspace schema). Pages
  /// carry their properties as [NotCMSProperties].
  NotCMSDatabase<NotCMSProperties> database(String databaseId) =>
      NotCMSDatabase(this, databaseId, NotCMSProperties.new);

  /// The database with [databaseId], decoding each page's properties with
  /// [propertiesFromJson]. The generated client uses this.
  NotCMSDatabase<P> databaseOf<P>(
    String databaseId,
    P Function(Map<String, Object?> properties) propertiesFromJson,
  ) => NotCMSDatabase(this, databaseId, propertiesFromJson);

  /// Close the HTTP client this object created. Does nothing for a client you
  /// passed to the constructor.
  void close() {
    if (_ownsHttpClient) _httpClient.close();
  }

  /// Build an API URL. Each segment is encoded as one path segment, so an ID
  /// that contains "/", "?" or "#" cannot change the path or add parameters.
  Uri _url(List<String> segments, [Map<String, String> query = const {}]) {
    return Uri(
      scheme: _apiHost.scheme,
      userInfo: _apiHost.userInfo,
      host: _apiHost.host,
      port: _apiHost.hasPort ? _apiHost.port : null,
      pathSegments: [
        ..._apiHost.pathSegments.where((segment) => segment.isNotEmpty),
        ...segments,
      ],
      queryParameters: query.isEmpty ? null : query,
    );
  }

  /// GET the `data` field of a content API response and decode it.
  Future<NotCMSResult<T>> _get<T>(
    Uri Function() createUrl,
    T Function(Object? data) decode,
  ) async {
    http.Response? response;
    try {
      response = await _httpClient.get(
        createUrl(),
        headers: {'Authorization': 'Bearer $_secretKey'},
      );
      final body = utf8.decode(response.bodyBytes, allowMalformed: true);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        final status = [
          response.statusCode,
          if (response.reasonPhrase case final reason? when reason.isNotEmpty)
            reason,
        ].join(' ');
        return NotCMSFailure(
          NotCMSException(
            'Failed to fetch data. [$status]: $body',
            statusCode: response.statusCode,
            body: body,
          ),
          response,
        );
      }
      final json = jsonDecode(body);
      if (json is! Map || !json.containsKey('data')) {
        throw const FormatException('The response has no "data" field.');
      }
      return NotCMSSuccess(decode(json['data']), response);
    } on NotCMSException catch (error) {
      return NotCMSFailure(error, response);
    } catch (error) {
      return NotCMSFailure(
        NotCMSException(
          response == null
              ? 'Failed to fetch data: $error'
              : 'Failed to read the response: $error',
          statusCode: response?.statusCode,
          cause: error,
        ),
        response,
      );
    }
  }
}

/// One database of a workspace. Get it from [NotCMSClient.database] or the
/// generated client.
class NotCMSDatabase<P> {
  NotCMSDatabase(this._client, this.id, this._propertiesFromJson);

  final NotCMSClient _client;

  /// The database ID.
  final String id;

  final P Function(Map<String, Object?> properties) _propertiesFromJson;

  /// List the pages of the database.
  ///
  /// [where] is a map of property name to a value or a condition, combined
  /// with AND. A [DateTime] is sent as a UTC timestamp.
  ///
  /// ```dart
  /// await db.list(
  ///   where: {
  ///     'published': true,
  ///     'tags': {'contains': 'news'},
  ///     'released_at': {'on_or_before': DateTime.now()},
  ///   },
  ///   sort: const NotCMSSort.desc('released_at'),
  /// );
  /// ```
  ///
  /// Use `{'id': {'in': [...]}}` to fetch up to 100 pages by ID.
  ///
  /// Pages omit [NotCMSPage.content] unless [includeContent] is true. [limit]
  /// returns only the first pages after filtering and sorting.
  Future<NotCMSResult<List<NotCMSPage<P>>>> list({
    Map<String, Object?>? where,
    NotCMSSort? sort,
    bool includeContent = false,
    int? limit,
  }) {
    return _client._get(
      () => _pagesUrl(
        where: where,
        sort: sort,
        includeContent: includeContent,
        limit: limit,
      ),
      _decodePages,
    );
  }

  /// The first matching page with its content, or null data when no page
  /// matches. Takes the same [where] and [sort] as [list] and reads the same
  /// synchronized data, in one request.
  Future<NotCMSResult<NotCMSPage<P>?>> getFirst({
    Map<String, Object?>? where,
    NotCMSSort? sort,
  }) {
    return _client._get(
      () => _pagesUrl(where: where, sort: sort, includeContent: true, limit: 1),
      (data) {
        final pages = _decodePages(data);
        return pages.isEmpty ? null : pages.first;
      },
    );
  }

  /// The page with [pageId], including its content. A page that does not
  /// exist is a failure with status 404.
  Future<NotCMSResult<NotCMSPage<P>>> get(String pageId) {
    return _client._get(
      () =>
          _client._url(['ws', _client.workspaceId, 'db', id, 'pages', pageId]),
      _decodePage,
    );
  }

  Uri _pagesUrl({
    Map<String, Object?>? where,
    NotCMSSort? sort,
    required bool includeContent,
    int? limit,
  }) {
    return _client._url(
      ['ws', _client.workspaceId, 'db', id, 'pages'],
      {
        if (where != null) 'filter': jsonEncode(where, toEncodable: _encode),
        if (sort != null) 'sort': jsonEncode(sort),
        if (includeContent) 'include': 'content',
        if (limit != null) 'limit': '$limit',
      },
    );
  }

  static Object? _encode(Object? value) =>
      value is DateTime
          ? value.toUtc().toIso8601String()
          // ignore: avoid_dynamic_calls
          : (value as dynamic).toJson();

  List<NotCMSPage<P>> _decodePages(Object? data) {
    if (data is! List) {
      throw const FormatException('Expected "data" to be a list of pages.');
    }
    return data.map(_decodePage).toList();
  }

  NotCMSPage<P> _decodePage(Object? data) {
    if (data is! Map) {
      throw const FormatException('Expected a page object.');
    }
    return NotCMSPage.fromJson(
      data.cast<String, Object?>(),
      _propertiesFromJson,
    );
  }
}
