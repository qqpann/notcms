import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:notcms/src/codegen.dart';
import 'package:notcms/src/schema.dart';
import 'package:test/test.dart';

import 'fixtures/schema.g.dart';
import 'fixtures/schema_response.dart';

void main() {
  group('parseSchemaResponse', () {
    test('reads databases, properties and options', () {
      final schema = parseSchemaResponse(schemaResponse);
      expect(schema.databases.map((database) => database.name), [
        'blog',
        'Blog',
        'ブログ',
      ]);
      final blog = schema.databases.first;
      expect(blog.id, 'nids_blog');
      expect(blog.properties['Tags'], 'multi_select');
      expect(blog.options['Tags'], ['news', 'リリース']);
    });

    test('moves properties of unknown types out of the schema', () {
      final schema = parseSchemaResponse(schemaResponse);
      final blog = schema.databases.first;
      expect(blog.properties.keys, isNot(contains('location')));
      expect(blog.properties.keys, isNot(contains('future')));
      expect(blog.options.keys, isNot(contains('location')));
      expect(
        schema.unsupportedProperties.map(
          (property) => (
            property.database,
            property.property,
            property.type,
            property.undelivered,
          ),
        ),
        [
          ('blog', 'location', 'place', true),
          ('blog', 'future', 'some_new_type', false),
        ],
      );
    });

    test('rejects a payload it does not understand', () {
      for (final payload in <Object?>[
        null,
        <Object?>[],
        {'schema': <Object?>[]},
        {
          'schema': {'blog': 'x'},
        },
        {
          'schema': {
            'blog': {'properties': <String, Object?>{}},
          },
        },
        {
          'schema': {
            'blog': {
              'id': 'x',
              'properties': {'title': 1},
            },
          },
        },
        {
          'schema': {
            'blog': {
              'id': 'x',
              'properties': {'title': 'title'},
              'options': {'title': 'x'},
            },
          },
        },
      ]) {
        expect(
          () => parseSchemaResponse(payload),
          throwsFormatException,
          reason: '$payload',
        );
      }
    });
  });

  group('generateSchemaSource', () {
    // The fixture is imported below, so the analyzer and these tests check
    // that the generated code compiles and works.
    test('matches the committed fixture', () {
      expect(
        generateSchemaSource(parseSchemaResponse(schemaResponse)),
        File('test/fixtures/schema.g.dart').readAsStringSync(),
        reason: 'Run `dart run tool/update_fixture.dart` and review the diff.',
      );
    });

    test('the generated client reads typed properties', () async {
      late Uri requested;
      final nc = NotCMS(
        secretKey: 'key',
        workspaceId: 'ws',
        httpClient: MockClient((request) async {
          requested = request.url;
          return http.Response.bytes(
            utf8.encode(
              jsonEncode({
                'data': [
                  {
                    'id': 'page-1',
                    'title': 'Hello',
                    'properties': {
                      'title': 'Hello',
                      'Published': true,
                      'released_at': '2026-10-11',
                      'Tags': ['news'],
                      'language': 'ja',
                      'views': 1.5,
                      'score': 'A',
                      'totals': ['1', '2'],
                      'writers': ['writer-1'],
                      'class': 'reserved',
                      'raw': 'shadowed',
                      'Released At': '2026-10-01T00:00:00.000Z',
                      '2nd author': ['user-1'],
                      'タイトル': '題',
                      r"it's $5": 'https://example.com',
                    },
                  },
                ],
              }),
            ),
            200,
          );
        }),
      );

      final result = await nc.blog.list();
      expect(requested.path, '/v1/ws/ws/db/nids_blog/pages');
      final properties = result.dataOrThrow.single.properties;
      expect(properties.title, 'Hello');
      expect(properties.published, isTrue);
      expect(properties.releasedAt, '2026-10-11');
      expect(properties.tags, ['news']);
      expect(properties.language, 'ja');
      expect(properties.views, 1.5);
      expect(properties.score, 'A');
      expect(properties.totals, ['1', '2']);
      expect(properties.writers, ['writer-1']);
      expect(properties.class2, 'reserved');
      expect(properties.raw2, 'shadowed');
      expect(properties.releasedAt2, '2026-10-01T00:00:00.000Z');
      expect(properties.p2ndAuthor, ['user-1']);
      expect(properties.itS5, 'https://example.com');
      expect(properties.raw.string('タイトル'), '題');

      await nc.blog2.list();
      expect(requested.path, '/v1/ws/ws/db/nids_blog_2/pages');
    });
  });
}
