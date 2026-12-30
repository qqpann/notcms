// Regenerate test/fixtures/schema.g.dart after changing the generator:
//   dart run tool/update_fixture.dart
import 'dart:io';

import 'package:notcms/src/codegen.dart';
import 'package:notcms/src/schema.dart';

import '../test/fixtures/schema_response.dart';

void main() {
  File('test/fixtures/schema.g.dart').writeAsStringSync(
    generateSchemaSource(parseSchemaResponse(schemaResponse)),
  );
}
