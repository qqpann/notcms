import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:notcms/notcms.dart';
import 'package:test/test.dart';

http.Response json(Object? body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: {'content-type': 'application/json'},
);

void main() {
  late List<http.Request> requests;

  NotCMSClient clientReturning(
    http.Response Function(http.Request request) respond, {
    String? apiHost,
  }) {
    requests = [];
    return NotCMSClient(
      secretKey: 'ncsec_test',
      workspaceId: 'ws 1',
      apiHost: apiHost,
      httpClient: MockClient((request) async {
        requests.add(request);
        return respond(request);
      }),
    );
  }

  const page = {
    'id': 'page-1',
    'title': 'こんにちは',
    'properties': {
      'published': true,
      'views': 3,
      'tags': ['a', 'b'],
      'released_at': '2026-10-11',
      'slug': 'hello',
      'empty': null,
    },
  };

  group('NotCMSClient', () {
    test('requires a secret key and a workspace ID', () {
      expect(
        () => NotCMSClient(workspaceId: 'ws'),
        throwsA(
          isA<ArgumentError>().having(
            (error) => '${error.message}',
            'message',
            contains('NOTCMS_SECRET_KEY'),
          ),
        ),
      );
      expect(
        () => NotCMSClient(secretKey: 'key', workspaceId: ' '),
        throwsA(
          isA<ArgumentError>().having(
            (error) => '${error.message}',
            'message',
            contains('NOTCMS_WORKSPACE_ID'),
          ),
        ),
      );
    });
  });

  group('list', () {
    test('requests the pages and decodes them', () async {
      final client = clientReturning(
        (_) => json({
          'data': [page],
        }),
      );
      final result = await client.database('nids_1').list();

      final request = requests.single;
      expect(request.method, 'GET');
      expect(
        request.url.toString(),
        'https://api.notcms.com/v1/ws/ws%201/db/nids_1/pages',
      );
      expect(request.headers['Authorization'], 'Bearer ncsec_test');

      expect(result, isA<NotCMSSuccess<List<NotCMSPage<NotCMSProperties>>>>());
      expect(result.isSuccess, isTrue);
      expect(result.response?.statusCode, 200);
      final post = result.dataOrThrow.single;
      expect(post.id, 'page-1');
      expect(post.title, 'こんにちは');
      expect(post.content, isNull);
      expect(post.properties.boolean('published'), isTrue);
      expect(post.properties.number('views'), 3);
      expect(post.properties.stringList('tags'), ['a', 'b']);
      expect(post.properties.string('slug'), 'hello');
      expect(post.properties.dateTime('released_at'), DateTime(2026, 10, 11));
      expect(post.properties['empty'], isNull);
      // A reader for another type returns null instead of throwing.
      expect(post.properties.string('views'), isNull);
      expect(post.properties.stringList('slug'), isNull);
      expect(post.properties.string('missing'), isNull);
    });

    test('sends where, sort, include and limit', () async {
      final client = clientReturning((_) => json({'data': <Object?>[]}));
      await client
          .database('nids_1')
          .list(
            where: {
              'published': true,
              'tags': {'contains': 'ニュース'},
              'released_at': {
                'on_or_before': DateTime.parse('2026-10-11T09:00:00+09:00'),
              },
            },
            sort: const NotCMSSort.desc('released_at'),
            includeContent: true,
            limit: 5,
          );

      final query = requests.single.url.queryParameters;
      expect(jsonDecode(query['filter']!), {
        'published': true,
        'tags': {'contains': 'ニュース'},
        'released_at': {'on_or_before': '2026-10-11T00:00:00.000Z'},
      });
      expect(jsonDecode(query['sort']!), {'released_at': 'desc'});
      expect(query['include'], 'content');
      expect(query['limit'], '5');
    });

    test('omits the query when no option is passed', () async {
      final client = clientReturning((_) => json({'data': <Object?>[]}));
      await client.database('nids_1').list();
      expect(requests.single.url.hasQuery, isFalse);
    });

    test('uses a custom API host and keeps its path', () async {
      final client = clientReturning(
        (_) => json({'data': <Object?>[]}),
        apiHost: 'http://localhost:8787/v1/',
      );
      await client.database('db').list();
      expect(
        requests.single.url.toString(),
        'http://localhost:8787/v1/ws/ws%201/db/db/pages',
      );
    });
  });

  group('getFirst', () {
    test('requests one page with content', () async {
      final client = clientReturning(
        (_) => json({
          'data': [
            {...page, 'content': '# Hello'},
          ],
        }),
      );
      final result = await client
          .database('nids_1')
          .getFirst(where: {'slug': 'hello'});

      final query = requests.single.url.queryParameters;
      expect(query['limit'], '1');
      expect(query['include'], 'content');
      expect(jsonDecode(query['filter']!), {'slug': 'hello'});
      expect(result.dataOrThrow?.content, '# Hello');
    });

    test('succeeds with null when no page matches', () async {
      final client = clientReturning((_) => json({'data': <Object?>[]}));
      final result = await client.database('nids_1').getFirst();
      expect(result.isSuccess, isTrue);
      expect(result.dataOrThrow, isNull);
    });
  });

  group('get', () {
    test('encodes the page ID as one path segment', () async {
      final client = clientReturning(
        (_) => json({
          'data': {...page, 'content': 'body'},
        }),
      );
      final result = await client.database('nids_1').get('a/b?c#d');
      expect(
        requests.single.url.toString(),
        'https://api.notcms.com/v1/ws/ws%201/db/nids_1/pages/a%2Fb%3Fc%23d',
      );
      expect(result.dataOrThrow.content, 'body');
    });

    test('decodes typed properties with databaseOf', () async {
      final client = clientReturning((_) => json({'data': page}));
      final result = await client
          .databaseOf('nids_1', (json) => json['slug'] as String?)
          .get('page-1');
      expect(result.dataOrThrow.properties, 'hello');
    });
  });

  group('failures', () {
    test('returns the status, body and Retry-After of an error', () async {
      final client = clientReturning(
        (_) => http.Response(
          '{"error":"rate_limited"}',
          429,
          headers: {'retry-after': '60'},
          reasonPhrase: 'Too Many Requests',
        ),
      );
      final result = await client.database('nids_1').list();

      expect(result.isSuccess, isFalse);
      expect(result.dataOrNull, isNull);
      expect(() => result.dataOrThrow, throwsA(isA<NotCMSException>()));
      final failure = result as NotCMSFailure;
      expect(failure.statusCode, 429);
      expect(failure.retryAfter, const Duration(seconds: 60));
      expect(failure.error.statusCode, 429);
      expect(failure.error.body, '{"error":"rate_limited"}');
      expect(
        failure.error.message,
        'Failed to fetch data. [429 Too Many Requests]: '
        '{"error":"rate_limited"}',
      );
    });

    test('returns a failure without a response on a network error', () async {
      final client = clientReturning(
        (_) => throw http.ClientException('connection refused'),
      );
      final result = await client.database('nids_1').get('page-1');

      final failure = result as NotCMSFailure;
      expect(failure.response, isNull);
      expect(failure.statusCode, isNull);
      expect(failure.retryAfter, isNull);
      expect(failure.error.cause, isA<http.ClientException>());
      expect(failure.error.message, contains('connection refused'));
    });

    test(
      'returns a failure for a body that is not the expected JSON',
      () async {
        for (final body in ['<html>', '{"pages":[]}', '{"data":{}}', '[]']) {
          final client = clientReturning((_) => http.Response(body, 200));
          final result = await client.database('nids_1').list();
          expect(result, isA<NotCMSFailure<Object?>>(), reason: body);
          expect(result.response?.statusCode, 200);
        }
      },
    );

    test('returns a failure for a filter value that is not JSON', () async {
      final client = clientReturning((_) => json({'data': <Object?>[]}));
      final result = await client
          .database('nids_1')
          .list(where: {'published': Object()});
      expect(result, isA<NotCMSFailure<Object?>>());
      expect(requests, isEmpty);
    });
  });
}
