import 'package:flutter/material.dart';

import 'data/local_database.dart';
import 'models/bookmark.dart';
import 'services/api_service.dart';
import 'services/auth_service.dart';
import 'services/sync_service.dart';
import 'ui/screens/home_screen.dart';
import 'ui/screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = await LocalDatabase.openDefault();
  final api = ApiService(baseUrl: 'https://prism.photon.fun');
  final auth = AuthService(api: api);
  final sync = SyncService(db: db, api: api);
  final restored = await auth.restoreSession();

  runApp(PrismApp(
    db: db,
    api: api,
    auth: auth,
    sync: sync,
    initialUser: restored.user,
  ));
}

class PrismApp extends StatefulWidget {
  const PrismApp({
    super.key,
    required this.db,
    required this.api,
    required this.auth,
    required this.sync,
    this.initialUser,
  });

  final LocalDatabase db;
  final ApiService api;
  final AuthService auth;
  final SyncService sync;
  final UserProfile? initialUser;

  @override
  State<PrismApp> createState() => _PrismAppState();
}

class _PrismAppState extends State<PrismApp> {
  UserProfile? _user;

  @override
  void initState() {
    super.initState();
    _user = widget.initialUser;
  }

  @override
  void dispose() {
    widget.sync.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Prism',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF0F172A),
          brightness: Brightness.light,
        ),
        scaffoldBackgroundColor: const Color(0xFFF8FAFC),
      ),
      home: _user == null
          ? LoginScreen(
              api: widget.api,
              auth: widget.auth,
              onSignedIn: (user) => setState(() => _user = user),
            )
          : HomeScreen(
              user: _user!,
              db: widget.db,
              api: widget.api,
              auth: widget.auth,
              sync: widget.sync,
              onSignedOut: () => setState(() => _user = null),
            ),
    );
  }
}
