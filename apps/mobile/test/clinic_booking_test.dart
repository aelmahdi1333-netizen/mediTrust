import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:medical_portal/clinic_booking.dart';

void main() {
  testWidgets('family booking list uses chosen dependent and never the contact number', (tester) async {
    final calls = <String?>[];
    Future<dynamic> request(String path, {Object? body, String? patientProfile}) async {
      if (path == '/me/dependents') return [{'id': 'test-dependent', 'fullName': 'Test dependent'}];
      if (path == '/clinics/my-appointments') calls.add(patientProfile);
      return [];
    }
    await tester.pumpWidget(MaterialApp(home: ClinicBookingScreen(request: request, profileId: 'test-dependent', showAppointments: true)));
    await tester.pumpAndSettle();
    expect(calls, ['test-dependent']);
    expect(find.text('Test dependent'), findsWidgets);
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();
    expect(find.text('Clinic appointments'), findsOneWidget);
    expect(Directionality.of(tester.element(find.text('Clinic appointments'))), TextDirection.ltr);
  });
}
