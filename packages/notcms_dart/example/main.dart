import 'package:notcms/notcms.dart';

Future<void> main() async {
  // Or build with --dart-define=NOTCMS_SECRET_KEY=... and
  // --dart-define=NOTCMS_WORKSPACE_ID=... and omit the arguments.
  final client = NotCMSClient(
    secretKey: 'your-secret-key',
    workspaceId: 'your-workspace-id',
  );
  final blog = client.database('your-database-id');

  final result = await blog.list(
    where: {'published': true},
    sort: const NotCMSSort.desc('released_at'),
  );
  switch (result) {
    case NotCMSSuccess(data: final posts):
      for (final post in posts) {
        print('${post.title} ${post.properties.string('slug')}');
      }
    case NotCMSFailure(:final error, :final statusCode):
      print('Failed ($statusCode): $error');
  }

  client.close();
}
