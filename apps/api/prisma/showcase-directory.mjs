import 'dotenv/config';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../../dist/generated/prisma/client.js';
import { cairoDate, cairoLocalInstant } from '../../../dist/cairo-time.js';

// Dedicated showcase batch namespace: isolated from real rows and from demo-directory.mjs unit fixtures.
export const SHOWCASE_NAMESPACE = 'meditrust:showcase-demo:v1:';

function id(key) {
  const h = createHash('sha256').update(SHOWCASE_NAMESPACE + key).digest('hex').slice(0, 32);
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20);
}

const allowedTables = [
  'User', 'Company', 'Membership', 'PatientProfile', 'Provider',
  'Specialty', 'ProviderSpecialty', 'DoctorProfile', 'AvailabilitySlot', 'Appointment',
];
function table(name) {
  if (!allowedTables.includes(name)) throw Error('Unknown showcase table: ' + name);
  return Prisma.raw('"' + name + '"');
}

export const SHOWCASE_SPECIALTIES = [
  ['internal', 'باطنة', 'Internal Medicine'],
  ['cardio', 'قلب', 'Cardiology'],
  ['ortho', 'عظام', 'Orthopedics'],
  ['pediatric', 'أطفال', 'Pediatrics'],
  ['obgyn', 'نساء وتوليد', 'Obstetrics and Gynecology'],
  ['derma', 'جلدية', 'Dermatology'],
  ['eye', 'عيون', 'Ophthalmology'],
  ['ent', 'أنف وأذن وحنجرة', 'ENT'],
  ['dental', 'أسنان', 'Dentistry'],
  ['neuro', 'مخ وأعصاب', 'Neurology'],
  ['uro', 'مسالك بولية', 'Urology'],
  ['radio', 'أشعة', 'Radiology'],
];

export const SHOWCASE_FACILITIES = [
  {
    key: 'nile-horizon',
    code: '01',
    name: 'مستشفى أفق النيل التخصصي',
    type: 'HOSPITAL',
    city: 'القاهرة',
    area: 'مدينة نصر',
    addressLine: '١٤ شارع عباس العقاد، مدينة نصر، القاهرة',
    phone: '0220001101',
    emergencyPhone: '19901',
    open24Hours: true,
    photoPath: '/demo-media/facilities/fac-01.webp',
    adminEmail: 'hospital01@demo.meditrust.local',
    adminName: 'إدارة مستشفى أفق النيل التخصصي',
    specialties: [0, 1, 2, 3, 4],
  },
  {
    key: 'al-rowad',
    code: '02',
    name: 'مركز الرواد الطبي',
    type: 'CLINIC',
    city: 'الجيزة',
    area: 'الدقي',
    addressLine: '٢٨ شارع مصدق، الدقي، الجيزة',
    phone: '0230001102',
    emergencyPhone: null,
    open24Hours: false,
    photoPath: '/demo-media/facilities/fac-02.webp',
    adminEmail: 'hospital02@demo.meditrust.local',
    adminName: 'إدارة مركز الرواد الطبي',
    specialties: [5, 6, 7, 8, 9],
  },
  {
    key: 'marina-care',
    code: '03',
    name: 'مستشفى منارة البحر الطبي',
    type: 'HOSPITAL',
    city: 'الإسكندرية',
    area: 'سموحة',
    addressLine: '٩ شارع فوزي معاذ، سموحة، الإسكندرية',
    phone: '0340001103',
    emergencyPhone: '19903',
    open24Hours: true,
    photoPath: '/demo-media/facilities/fac-03.webp',
    adminEmail: 'hospital03@demo.meditrust.local',
    adminName: 'إدارة مستشفى منارة البحر الطبي',
    specialties: [10, 11, 0, 2, 4],
  },
  {
    key: 'delta-clinics',
    code: '04',
    name: 'عيادات الدلتا التخصصية',
    type: 'CLINIC',
    city: 'المنصورة',
    area: 'حي الجامعة',
    addressLine: '٤٢ شارع جيهان، حي الجامعة، المنصورة',
    phone: '0502001104',
    emergencyPhone: null,
    open24Hours: false,
    photoPath: '/demo-media/facilities/fac-04.webp',
    adminEmail: 'hospital04@demo.meditrust.local',
    adminName: 'إدارة عيادات الدلتا التخصصية',
    specialties: [1, 3, 5, 6, 8],
  },
  {
    key: 'al-waha',
    code: '05',
    name: 'مستشفى الواحة التخصصي',
    type: 'HOSPITAL',
    city: 'طنطا',
    area: 'وسط المدينة',
    addressLine: '١٧ شارع البحر، وسط المدينة، طنطا',
    phone: '0403001105',
    emergencyPhone: '19905',
    open24Hours: true,
    photoPath: '/demo-media/facilities/fac-05.webp',
    adminEmail: 'hospital05@demo.meditrust.local',
    adminName: 'إدارة مستشفى الواحة التخصصي',
    specialties: [7, 9, 10, 11, 0],
  },
  {
    key: 'canal-medical',
    code: '06',
    name: 'مركز القناة للرعاية الطبية',
    type: 'CLINIC',
    city: 'الإسماعيلية',
    area: 'وسط المدينة',
    addressLine: '٢١ شارع السلطان حسين، الإسماعيلية',
    phone: '0643001106',
    emergencyPhone: null,
    open24Hours: false,
    photoPath: '/demo-media/facilities/fac-06.webp',
    adminEmail: 'hospital06@demo.meditrust.local',
    adminName: 'إدارة مركز القناة للرعاية الطبية',
    specialties: [2, 3, 4, 5, 6],
  },
];

// 30 fictional Egyptian doctors (5 per facility, matching facility specialties in order)
export const SHOWCASE_DOCTORS = [
  // Facility 01: مستشفى أفق النيل التخصصي [0, 1, 2, 3, 4]
  { num: 1, fi: 0, si: 0, name: 'د. طارق المنشاوي', title: 'استشاري الأمراض الباطنة والسكر', years: 18, qual: 'دكتوراه الأمراض الباطنة، جامعة القاهرة', bioAr: 'متخصص في متابعة الأمراض المزمنة والسكري وارتفاع ضغط الدم واضطرابات الجهاز الهضمي.', bioEn: 'Specialist in chronic disease care, diabetes, hypertension, and digestive disorders.', langs: ['العربية', 'English'] },
  { num: 2, fi: 0, si: 1, name: 'د. كريم الشاذلي', title: 'استشاري أمراض القلب والقسطرة', years: 15, qual: 'ماجستير ودكتوراه أمراض القلب، جامعة عين شمس', bioAr: 'خبرة في تشخيص وعلاج أمراض الشرايين التاجية واضطراب نبضات القلب ومتابعة الإيكو.', bioEn: 'Experienced in coronary artery disease, arrhythmias, and echocardiography follow-up.', langs: ['العربية', 'English'] },
  { num: 3, fi: 0, si: 2, name: 'د. هشام الجوهري', title: 'استشاري جراحة العظام والمفاصل', years: 20, qual: 'دكتوراه جراحة العظام، جامعة القاهرة', bioAr: 'متخصص في إصابات الملاعب وخشونة المفاصل ومناظير الركبة والكتف.', bioEn: 'Focused on sports injuries, joint degeneration, and knee/shoulder arthroscopy.', langs: ['العربية', 'English'] },
  { num: 4, fi: 0, si: 3, name: 'د. نادية عبد الرحمن', title: 'استشاري طب الأطفال وحديثي الولادة', years: 14, qual: 'ماجستير طب الأطفال، جامعة عين شمس', bioAr: 'متابعة نمو الأطفال والتطعيمات وأمراض الصدر والحساسية لدى الرضع والأطفال.', bioEn: 'Child growth monitoring, vaccinations, and pediatric respiratory and allergy care.', langs: ['العربية', 'English'] },
  { num: 5, fi: 0, si: 4, name: 'د. منى السعيد', title: 'استشاري أمراض النساء والتوليد', years: 17, qual: 'دكتوراه أمراض النساء والتوليد، جامعة القاهرة', bioAr: 'متابعة الحمل الطبيعي وعالي الخطورة والفحوصات الدورية لصحة المرأة.', bioEn: 'Routine and high-risk prenatal care and comprehensive women’s health consultations.', langs: ['العربية', 'English'] },

  // Facility 02: مركز الرواد الطبي [5, 6, 7, 8, 9]
  { num: 6, fi: 1, si: 5, name: 'د. سلمى حسنين', title: 'أخصائي الأمراض الجلدية والتجميل الطبي', years: 9, qual: 'ماجستير الأمراض الجلدية، جامعة القاهرة', bioAr: 'تشخيص وعلاج حساسية الجلد والأكزيما وتساقط الشعر والعناية الطبية بالبشرة.', bioEn: 'Diagnosis and treatment of eczema, skin allergies, hair loss, and medical skincare.', langs: ['العربية', 'English'] },
  { num: 7, fi: 1, si: 6, name: 'د. عمرو الدسوقي', title: 'استشاري طب وجراحة العيون', years: 16, qual: 'دكتوراه طب وجراحة العيون، جامعة عين شمس', bioAr: 'فحص قاع العين والمياه البيضاء وتصحيح الإبصار ومتابعة شبكية مرضى السكري.', bioEn: 'Retinal exams, cataract care, vision correction, and diabetic eye follow-up.', langs: ['العربية', 'English'] },
  { num: 8, fi: 1, si: 7, name: 'د. شريف فوزي', title: 'استشاري الأنف والأذن والحنجرة', years: 13, qual: 'ماجستير الأنف والأذن والحنجرة، جامعة القاهرة', bioAr: 'علاج التهابات الجيوب الأنفية المزمنة واضطرابات السمع وحساسية الأنف.', bioEn: 'Management of chronic sinusitis, hearing evaluations, and allergic rhinitis.', langs: ['العربية'] },
  { num: 9, fi: 1, si: 8, name: 'د. ياسمين الشرقاوي', title: 'أخصائي طب وجراحة الفم والأسنان', years: 8, qual: 'ماجستير علاج الجذور والتركيبات، جامعة القاهرة', bioAr: 'علاج جذور الأسنان والتركيبات الثابتة والفحوصات الوقائية الدورية.', bioEn: 'Endodontics, fixed prosthodontics, and preventive dental checkups.', langs: ['العربية', 'English'] },
  { num: 10, fi: 1, si: 9, name: 'د. وليد العطار', title: 'استشاري المخ والأعصاب', years: 19, qual: 'دكتوراه طب المخ والأعصاب، جامعة عين شمس', bioAr: 'تشخيص الصداع النصفي والتهاب الأعصاب الطرفية واضطرابات النوم والذاكرة.', bioEn: 'Evaluation of migraines, peripheral neuropathy, sleep and memory disorders.', langs: ['العربية', 'English'] },

  // Facility 03: مستشفى منارة البحر الطبي [10, 11, 0, 2, 4]
  { num: 11, fi: 2, si: 10, name: 'د. حاتم البنا', title: 'استشاري جراحة المسالك البولية', years: 16, qual: 'دكتوراه جراحة المسالك البولية، جامعة الإسكندرية', bioAr: 'علاج حصوات الكلى والمسالك البولية ومشكلات البروستاتا بالمنظار.', bioEn: 'Kidney stone management, urologic endoscopy, and prostate health.', langs: ['العربية', 'English'] },
  { num: 12, fi: 2, si: 11, name: 'د. رانيا مطاوع', title: 'استشاري الأشعة التشخيصية', years: 12, qual: 'ماجستير الأشعة التشخيصية، جامعة الإسكندرية', bioAr: 'قراءة ومتابعة فحوصات الرنين المغناطيسي والأشعة المقطعية والموجات فوق الصوتية.', bioEn: 'Diagnostic MRI, CT, and ultrasound imaging interpretation and consultation.', langs: ['العربية', 'English'] },
  { num: 13, fi: 2, si: 0, name: 'د. محمود زهران', title: 'استشاري الباطنة والغدد الصماء', years: 22, qual: 'دكتوراه الباطنة والغدد الصماء، جامعة الإسكندرية', bioAr: 'متابعة اضطرابات الغدة الدرقية والسكري والأمراض الباطنية المزمنة.', bioEn: 'Thyroid disorders, diabetes care, and comprehensive internal medicine.', langs: ['العربية', 'English'] },
  { num: 14, fi: 2, si: 2, name: 'د. خالد نصار', title: 'أخصائي جراحة العظام والعمود الفقري', years: 13, qual: 'ماجستير جراحة العظام، جامعة الإسكندرية', bioAr: 'علاج آلام أسفل الظهر والانزلاق الغضروفي وإصابات المفاصل.', bioEn: 'Lower back pain, disc prolapse management, and orthopedic rehabilitation.', langs: ['العربية'] },
  { num: 15, fi: 2, si: 4, name: 'د. دينا خليل', title: 'أخصائي أمراض النساء والتوليد', years: 11, qual: 'ماجستير النساء والتوليد، جامعة الإسكندرية', bioAr: 'رعاية الحوامل والمتابعة بالسونار وعلاج اضطرابات الهرمونات النسائية.', bioEn: 'Prenatal ultrasound follow-up and gynecologic endocrine care.', langs: ['العربية', 'English'] },

  // Facility 04: عيادات الدلتا التخصصية [1, 3, 5, 6, 8]
  { num: 16, fi: 3, si: 1, name: 'د. أحمد عفيفي', title: 'استشاري أمراض القلب والأوعية الدموية', years: 18, qual: 'دكتوراه أمراض القلب، جامعة المنصورة', bioAr: 'متابعة مرضى الضغط والقلب وإجراء رسم القلب بالمجهود وتقييم المخاطر القلبية.', bioEn: 'Hypertension and cardiac risk management with stress ECG assessment.', langs: ['العربية', 'English'] },
  { num: 17, fi: 3, si: 3, name: 'د. هبة الشناوي', title: 'أخصائي طب الأطفال والتغذية العلاجية', years: 10, qual: 'ماجستير طب الأطفال، جامعة المنصورة', bioAr: 'متابعة تغذية الأطفال ونقص الوزن وحساسية الألبان والأمراض الموسمية.', bioEn: 'Pediatric nutrition, growth follow-up, and seasonal illness care.', langs: ['العربية'] },
  { num: 18, fi: 3, si: 5, name: 'د. نهى رضوان', title: 'أخصائي الأمراض الجلدية والليزر', years: 9, qual: 'ماجستير الأمراض الجلدية، جامعة المنصورة', bioAr: 'علاج حب الشباب والتصبغات والأمراض الجلدية المزمنة للكبار والأطفال.', bioEn: 'Acne, pigmentation, and chronic dermatologic care for adults and children.', langs: ['العربية', 'English'] },
  { num: 19, fi: 3, si: 6, name: 'د. حسام بركات', title: 'استشاري طب العيون والشبكية', years: 15, qual: 'دكتوراه طب العيون، جامعة المنصورة', bioAr: 'فحوصات النظر الدقيقة ومتابعة ضغط العين وعلاج جفاف والتهابات العين.', bioEn: 'Comprehensive eye exams, glaucoma monitoring, and dry eye management.', langs: ['العربية'] },
  { num: 20, fi: 3, si: 8, name: 'د. مروة كمال', title: 'أخصائي طب أسنان الأطفال والتقويم', years: 7, qual: 'ماجستير طب الأسنان، جامعة المنصورة', bioAr: 'رعاية أسنان الأطفال والحشوات التجميلية وتقويم الأسنان الوقائي.', bioEn: 'Pediatric dentistry, restorative care, and preventive orthodontics.', langs: ['العربية', 'English'] },

  // Facility 05: مستشفى الواحة التخصصي [7, 9, 10, 11, 0]
  { num: 21, fi: 4, si: 7, name: 'د. أيمن غنيم', title: 'استشاري الأنف والأذن والحنجرة', years: 17, qual: 'دكتوراه الأنف والأذن والحنجرة، جامعة طنطا', bioAr: 'تشخيص وعلاج الدوار واضطرابات التوازن والتهابات الأذن الوسطى والجيوب الأنفية.', bioEn: 'Vertigo, balance disorders, middle ear infections, and sinus care.', langs: ['العربية'] },
  { num: 22, fi: 4, si: 9, name: 'د. سامح القاضي', title: 'استشاري المخ والأعصاب والعمود الفقري', years: 21, qual: 'دكتوراه المخ والأعصاب، جامعة طنطا', bioAr: 'متابعة حالات السكتات الدماغية والصرع والصداع المزمن وآلام الأعصاب.', bioEn: 'Stroke follow-up, epilepsy, chronic headache, and nerve pain care.', langs: ['العربية', 'English'] },
  { num: 23, fi: 4, si: 10, name: 'د. مصطفى بدوي', title: 'أخصائي المسالك البولية والكلى', years: 14, qual: 'ماجستير جراحة المسالك البولية، جامعة طنطا', bioAr: 'تشخيص التهابات المسالك البولية المتكررة وحصوات الحالب والكلى.', bioEn: 'Recurrent urinary tract infections and ureteral/kidney stone care.', langs: ['العربية'] },
  { num: 24, fi: 4, si: 11, name: 'د. علاء سليمان', title: 'أخصائي الأشعة التشخيصية والموجات الصوتية', years: 12, qual: 'ماجستير الأشعة التشخيصية، جامعة طنطا', bioAr: 'فحوصات الدوبلر الملون والموجات فوق الصوتية على البطن والحوض والرقبة.', bioEn: 'Color Doppler and abdominal, pelvic, and neck diagnostic ultrasound.', langs: ['العربية', 'English'] },
  { num: 25, fi: 4, si: 0, name: 'د. سارة ممدوح', title: 'أخصائي الأمراض الباطنة والجهاز الهضمي', years: 9, qual: 'ماجستير الأمراض الباطنة، جامعة طنطا', bioAr: 'علاج ارتجاع المريء والقولون العصبي وفقر الدم ومتابعة التحاليل الدورية.', bioEn: 'GERD, IBS, anemia management, and preventive lab follow-up.', langs: ['العربية', 'English'] },

  // Facility 06: مركز القناة للرعاية الطبية [2, 3, 4, 5, 6]
  { num: 26, fi: 5, si: 2, name: 'د. تامر حجازي', title: 'استشاري جراحة العظام والكسور', years: 15, qual: 'ماجستير جراحة العظام، جامعة قناة السويس', bioAr: 'علاج الكسور وإصابات الأربطة وآلام المفاصل وبرامج التأهيل الحركي.', bioEn: 'Fracture care, ligament injuries, joint pain, and mobility rehab.', langs: ['العربية'] },
  { num: 27, fi: 5, si: 3, name: 'د. ريهام لطفي', title: 'أخصائي طب الأطفال وحديثي الولادة', years: 12, qual: 'ماجستير طب الأطفال، جامعة قناة السويس', bioAr: 'متابعة الرضع والأطفال في مراحل النمو وعلاج حساسية الصدر والأنف.', bioEn: 'Infant and child developmental checkups and pediatric asthma/allergy care.', langs: ['العربية', 'English'] },
  { num: 28, fi: 5, si: 4, name: 'د. عبير منصور', title: 'استشاري أمراض النساء والتوليد', years: 16, qual: 'دكتوراه أمراض النساء والتوليد، جامعة قناة السويس', bioAr: 'متابعة الحمل والولادة الآمنة والفحوصات الدورية لصحة الأم.', bioEn: 'Safe pregnancy follow-up, maternal care, and routine gynecologic checkups.', langs: ['العربية'] },
  { num: 29, fi: 5, si: 5, name: 'د. نورهان عادل', title: 'أخصائي الأمراض الجلدية', years: 7, qual: 'ماجستير الأمراض الجلدية، جامعة قناة السويس', bioAr: 'علاج التهابات البشرة والأكزيما ومشكلات الشعر والأظافر.', bioEn: 'Treatment of dermatitis, eczema, and hair and nail conditions.', langs: ['العربية', 'English'] },
  { num: 30, fi: 5, si: 6, name: 'د. باسل نجيب', title: 'أخصائي طب وجراحة العيون', years: 13, qual: 'ماجستير طب وجراحة العيون، جامعة قناة السويس', bioAr: 'كشف النظر وفحص القرنية وعلاج حساسية العين والالتهابات المتكررة.', bioEn: 'Refraction, corneal evaluation, and ocular allergy and infection care.', langs: ['العربية', 'English'] },
];

async function storeDemoPhoto(relWebpPath, ownerUuid) {
  const clean = relWebpPath.replace(/^\//, '');
  const candidates = [
    path.resolve('apps/web/dist', clean),
    path.resolve('apps/web/public', clean),
  ];
  const src = candidates.find((p) => fs.existsSync(p));
  if (!src) return null;
  const jpg = await sharp(src).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  const digest = createHash('sha256').update(jpg).digest('hex');
  const objectKey = `directory/${ownerUuid}/${digest}.jpg`;
  const uploadsRoot = process.env.LOCAL_STORAGE_DIR || process.env.UPLOAD_DIR || '/portal/uploads';
  const dest = path.resolve(uploadsRoot, objectKey);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, jpg);
  return objectKey;
}

async function ensureDemoRow(tx, tableName, key, createFn, updateFn) {
  const rowId = id(key);
  const [found] = await tx.$queryRaw(Prisma.sql`SELECT is_demo FROM ${table(tableName)} WHERE id=${rowId}::uuid`);
  if (found) {
    if (!found.is_demo) throw Error(`Showcase key collision on non-demo row: ${tableName} (${key})`);
    if (updateFn) await updateFn(rowId);
    return rowId;
  }
  await createFn(rowId);
  await tx.$executeRaw(Prisma.sql`UPDATE ${table(tableName)} SET is_demo=true WHERE id=${rowId}::uuid`);
  return rowId;
}

async function markSlots(tx, ids) {
  if (!ids.length) return;
  await tx.$executeRaw(Prisma.sql`UPDATE "AvailabilitySlot" SET is_demo=true WHERE id IN (${Prisma.join(ids.map((x) => Prisma.sql`${x}::uuid`))})`);
}

function datePlus(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export async function seedShowcaseDirectory(db, now = new Date()) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('meditrust-showcase-demo-v1', 0))) AS lock`;

    const requesterId = await ensureDemoRow(
      tx, 'User', 'requester',
      (rowId) => tx.user.create({
        data: {
          id: rowId,
          subject: SHOWCASE_NAMESPACE + 'requester',
          email: 'showcase-requester@demo.meditrust.local',
          displayName: 'حساب إعداد العرض',
          activatedAt: now,
          disabledAt: now,
        },
      }),
    );

    const specIds = [];
    for (const [i, [code, nameAr, nameEn]] of SHOWCASE_SPECIALTIES.entries()) {
      const existing = await tx.specialty.findUnique({ where: { code }, select: { id: true } });
      if (existing) {
        specIds.push(existing.id);
      } else {
        specIds.push(
          await ensureDemoRow(
            tx, 'Specialty', 'specialty:' + code,
            (rowId) => tx.specialty.create({ data: { id: rowId, code: 'showcase-' + code, nameAr, nameEn, sortOrder: i, active: true } }),
          ),
        );
      }
    }

    const facilityRefs = [];
    for (const fac of SHOWCASE_FACILITIES) {
      const providerUuid = id('provider:' + fac.key);
      const facPhotoKey = await storeDemoPhoto(fac.photoPath, providerUuid);
      const companyId = await ensureDemoRow(
        tx, 'Company', 'company:' + fac.key,
        (rowId) => tx.company.create({
          data: { id: rowId, name: fac.name, type: 'HOSPITAL', status: 'ACTIVE', requesterId, activatedAt: now },
        }),
        (rowId) => tx.company.update({ where: { id: rowId }, data: { name: fac.name } }),
      );

      const providerId = await ensureDemoRow(
        tx, 'Provider', 'provider:' + fac.key,
        (rowId) => tx.provider.create({
          data: {
            id: rowId,
            companyId,
            name: fac.name,
            type: fac.type,
            area: fac.area,
            city: fac.city,
            addressLine: fac.addressLine,
            phone: fac.phone,
            emergencyPhone: fac.emergencyPhone,
            open24Hours: fac.open24Hours,
            photoObjectKey: facPhotoKey,
            active: true,
          },
        }),
        (rowId) => tx.provider.update({
          where: { id: rowId },
          data: {
            name: fac.name,
            area: fac.area,
            city: fac.city,
            addressLine: fac.addressLine,
            phone: fac.phone,
            emergencyPhone: fac.emergencyPhone,
            open24Hours: fac.open24Hours,
            photoObjectKey: facPhotoKey,
          },
        }),
      );

      for (const si of fac.specialties) {
        const specialtyId = specIds[si];
        const [link] = await tx.$queryRaw`SELECT is_demo FROM "ProviderSpecialty" WHERE "providerId"=${providerId}::uuid AND "specialtyId"=${specialtyId}::uuid`;
        if (link && !link.is_demo) throw Error('Non-demo provider-specialty link collision');
        if (!link) {
          await tx.providerSpecialty.create({ data: { providerId, specialtyId } });
          await tx.$executeRaw`UPDATE "ProviderSpecialty" SET is_demo=true WHERE "providerId"=${providerId}::uuid AND "specialtyId"=${specialtyId}::uuid`;
        }
      }

      const adminUserId = await ensureDemoRow(
        tx, 'User', 'hospital-admin:' + fac.code,
        (rowId) => tx.user.create({
          data: {
            id: rowId,
            subject: `pending:showcase:hospital:${fac.code}`,
            email: fac.adminEmail,
            displayName: fac.adminName,
            activatedAt: now,
          },
        }),
        (rowId) => tx.user.update({ where: { id: rowId }, data: { displayName: fac.adminName, email: fac.adminEmail } }),
      );

      await ensureDemoRow(
        tx, 'Membership', 'hospital-admin-membership:' + fac.code,
        (rowId) => tx.membership.create({ data: { id: rowId, companyId, userId: adminUserId, role: 'ADMIN' } }),
      );

      facilityRefs.push({ fac, companyId, providerId });
    }

    let slotsCreated = 0;
    const today = cairoDate(now);

    for (const doc of SHOWCASE_DOCTORS) {
      const { fac, companyId, providerId } = facilityRefs[doc.fi];
      const specialtyId = specIds[doc.si];
      const numStr = String(doc.num).padStart(2, '0');
      const doctorUserUuid = id(`doctor-user:${numStr}`);
      const docPhotoKey = await storeDemoPhoto(`/demo-media/doctors/doc-${numStr}.webp`, doctorUserUuid);
      const email = `doctor${numStr}@demo.meditrust.local`;

      const userId = await ensureDemoRow(
        tx, 'User', `doctor-user:${numStr}`,
        (rowId) => tx.user.create({
          data: {
            id: rowId,
            subject: `pending:showcase:doctor:${numStr}`,
            email,
            displayName: doc.name,
            activatedAt: now,
          },
        }),
        (rowId) => tx.user.update({ where: { id: rowId }, data: { displayName: doc.name, email } }),
      );

      await ensureDemoRow(
        tx, 'Membership', `doctor-membership:${numStr}`,
        (rowId) => tx.membership.create({ data: { id: rowId, companyId, userId, role: 'DOCTOR' } }),
      );

      const doctorProfileId = await ensureDemoRow(
        tx, 'DoctorProfile', `doctor-profile:${numStr}`,
        (rowId) => tx.doctorProfile.create({
          data: {
            id: rowId,
            userId,
            specialtyId,
            title: doc.title,
            bioAr: doc.bioAr,
            bioEn: doc.bioEn,
            qualifications: doc.qual,
            yearsOfExperience: doc.years,
            languages: doc.langs,
            photoObjectKey: docPhotoKey,
            active: true,
          },
        }),
        (rowId) => tx.doctorProfile.update({
          where: { id: rowId },
          data: {
            title: doc.title,
            bioAr: doc.bioAr,
            bioEn: doc.bioEn,
            qualifications: doc.qual,
            yearsOfExperience: doc.years,
            languages: doc.langs,
            photoObjectKey: docPhotoKey,
          },
        }),
      );

      const rows = [];
      for (let day = 0; day < 14; day++) {
        const date = datePlus(today, day);
        const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
        if (weekday === doc.num % 7) continue;
        const startHour = doc.num % 2 === 0 ? 10 : 16;
        for (let i = 0; i < 4; i++) {
          const startsAt = cairoLocalInstant(date, startHour + Math.floor(i / 2), (i % 2) * 30);
          if (startsAt.getTime() <= now.getTime() + 60 * 60000) continue;
          const slotId = id(`slot:${numStr}:${startsAt.toISOString()}`);
          rows.push({
            id: slotId,
            doctorProfileId,
            providerId,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 30 * 60000),
            status: 'OPEN',
          });
        }
      }

      const inserted = await tx.availabilitySlot.createManyAndReturn({
        data: rows,
        skipDuplicates: true,
        select: { id: true },
      });
      await markSlots(tx, inserted.map((x) => x.id));
      slotsCreated += inserted.length;
    }

    return {
      namespace: SHOWCASE_NAMESPACE,
      providers: SHOWCASE_FACILITIES.length,
      doctors: SHOWCASE_DOCTORS.length,
      slotsCreated,
    };
  }, { timeout: 120000 });
}

export async function removeShowcaseDirectory(db) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('meditrust-showcase-demo-v1', 0))) AS lock`;
    const companyIds = SHOWCASE_FACILITIES.map((f) => id('company:' + f.key));
    const providerIds = SHOWCASE_FACILITIES.map((f) => id('provider:' + f.key));
    const userIds = [
      id('requester'),
      ...SHOWCASE_FACILITIES.map((f) => id('hospital-admin:' + f.code)),
      ...SHOWCASE_DOCTORS.map((d) => id(`doctor-user:${String(d.num).padStart(2, '0')}`)),
    ];
    const doctorProfileIds = SHOWCASE_DOCTORS.map((d) => id(`doctor-profile:${String(d.num).padStart(2, '0')}`));
    const specialtyIds = SHOWCASE_SPECIALTIES.map(([code]) => id('specialty:' + code));

    const [realBookings] = await tx.$queryRaw`
      SELECT count(*)::int AS n FROM "Appointment"
      WHERE NOT is_demo AND ("providerId" IN (${Prisma.join(providerIds.map((x) => Prisma.sql`${x}::uuid`))})
        OR "doctorProfileId" IN (${Prisma.join(doctorProfileIds.map((x) => Prisma.sql`${x}::uuid`))}))
    `;
    if (realBookings.n > 0) {
      throw Error(`Showcase removal refused: ${realBookings.n} real appointment(s) reference showcase doctors/facilities.`);
    }

    const removed = {};
    removed.Appointment = await tx.$executeRaw`
      DELETE FROM "Appointment"
      WHERE is_demo = true AND ("providerId" IN (${Prisma.join(providerIds.map((x) => Prisma.sql`${x}::uuid`))})
        OR "doctorProfileId" IN (${Prisma.join(doctorProfileIds.map((x) => Prisma.sql`${x}::uuid`))}))
    `;
    removed.AvailabilitySlot = await tx.$executeRaw`
      DELETE FROM "AvailabilitySlot"
      WHERE is_demo = true AND "doctorProfileId" IN (${Prisma.join(doctorProfileIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.DoctorProfile = await tx.$executeRaw`
      DELETE FROM "DoctorProfile"
      WHERE is_demo = true AND id IN (${Prisma.join(doctorProfileIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.ProviderSpecialty = await tx.$executeRaw`
      DELETE FROM "ProviderSpecialty"
      WHERE is_demo = true AND "providerId" IN (${Prisma.join(providerIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.Provider = await tx.$executeRaw`
      DELETE FROM "Provider"
      WHERE is_demo = true AND id IN (${Prisma.join(providerIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.Specialty = await tx.$executeRaw`
      DELETE FROM "Specialty"
      WHERE is_demo = true AND id IN (${Prisma.join(specialtyIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.Membership = await tx.$executeRaw`
      DELETE FROM "Membership"
      WHERE is_demo = true AND "companyId" IN (${Prisma.join(companyIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.Company = await tx.$executeRaw`
      DELETE FROM "Company"
      WHERE is_demo = true AND id IN (${Prisma.join(companyIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    removed.User = await tx.$executeRaw`
      DELETE FROM "User"
      WHERE is_demo = true AND id IN (${Prisma.join(userIds.map((x) => Prisma.sql`${x}::uuid`))})
    `;
    return removed;
  }, { timeout: 120000 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2];
  if (command !== 'seed' && command !== 'remove') throw Error('Use seed or remove');
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw Error('MIGRATION_DATABASE_URL is required');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    console.log(JSON.stringify(await (command === 'seed' ? seedShowcaseDirectory(db) : removeShowcaseDirectory(db))));
  } catch (error) {
    console.error(error?.message || 'Showcase operation failed; transaction rolled back.');
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
