import 'package:flutter_test/flutter_test.dart';
import 'package:medical_portal/local_document_experiment.dart';

void main() {
  const transcript = 'DEMO LAB\nHemoglobin: 13.2 g/dL\nGlucose: 94 mg/dL';

  test('keeps only distinct valid indices, preserving OCR values exactly', () {
    const response =
        '{"rows":[1,"Hemoglobin: 132 g/dL","Glucose: 94 mmol/L",'
        '"3",0,2,2,17]}';

    expect(localDraftRows(response, transcript), ['Hemoglobin: 13.2 g/dL']);
  });

  test('rejects incomplete output and invalid response shapes', () {
    expect(localDraftRows('{"rows":[3]', transcript), isEmpty);
    expect(localDraftRows('{"rows":"Glucose: 94 mg/dL"}', transcript), isEmpty);
  });
}
