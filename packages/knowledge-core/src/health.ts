import { contentWords, words } from './ask-search.ts';

// The owner's rule: what is known about health goes to an AI only with a question about health. So the two lists fail to different sides.
// A question needs a clear, whole word, or "disable the alarm" and "dawat" would count. A memory needs any sign at all, or "metformin" would slip out.

/** Words that make a question one about health. English, Roman Urdu and Urdu. */
const ASKS = new Set(
  words(
    `health ill illness illnesses sick sickness disease diseases medical doctor doctors hospital hospitals clinic clinics medicine medicines medication medications pills
    prescription prescriptions prescribed diagnosis diagnosed symptom symptoms surgery vaccine vaccines vaccination vaccinations vaccinated dose dosage blood bp insulin
    allergy allergies allergic diabetes diabetic asthma cancer fever pregnant pregnancy epilepsy hiv checkup
    sehat tabiyat tabiat bimari bimaari beemari bimar beemar dawa dawai dawaiyan bukhar ilaj aspatal mareez khoon
    صحت طبیعت بیماری بیماریاں بیمار دوا دوائی دوائیں دوائیاں ڈاکٹر ہسپتال اسپتال علاج بخار الرجی شوگر ذیابیطس بلڈ خون دمہ کینسر مریض`,
  ),
);
// These ask about health as a whole when nothing else is asked for with them.
const GENERAL = new Set(words('health ill illness illnesses sick sickness disease diseases medical sehat tabiyat tabiat bimari bimaari beemari صحت طبیعت بیماری بیماریاں'));
const FILLER = new Set(words('problem problems issue issues condition conditions history status current currently now know list all summary overview details like suffer suffering kaisi kaisa kaise kon konsi masla masail کیسی کیسا کون مسئلہ مسائل'));

const SIGNS = new Set(
  words(
    `healthy unhealthy dr nurse surgeon dentist tablet tablets pill capsule syrup injection inhaler antibiotic antibiotics painkiller panadol paracetamol ibuprofen aspirin brufen ventolin
    sugar cholesterol weight bmi pain headache migraine migraines cough flu covid corona dengue malaria typhoid jaundice infection infected wound fracture injury injured
    aids hepatitis tb tuberculosis std seizure seizures epileptic thyroid arthritis autism autistic adhd bipolar schizophrenia ptsd stroke anemia anaemia hypertension obesity eczema psoriasis ulcer
    hernia dementia alzheimer alzheimers parkinson parkinsons tumor tumour biopsy chemo chemotherapy dialysis transplant heart kidney kidneys liver lungs operation operated mri xray ultrasound ecg lab
    therapy therapist counselling psychiatrist psychologist mental anxiety panic suicidal suicide addiction addicted alcoholic rehab
    wheelchair deaf blind miscarriage abortion ivf fertility menopause contraceptive contraception patient patients treatment
    supplement supplements calcium zinc magnesium folic folate melatonin collagen b12 herbal homeopathic homeopathy
    dard khansi shugar mirgi zakhm hamla yarqan dama faalij falij vitaman vitamen goli goliyan goliyaan ispaghol isabgol
    درد کھانسی مرگی فالج زخم حمل حاملہ یرقان ہیپاٹائٹس ایڈز گردہ گردے جگر پریشر ٹیکہ ویکسین معذور ڈپریشن آپریشن
    گولی گولیاں گولیوں سپلیمنٹ سپلیمنٹس کیلشیم زنک میگنیشیم اسپغول`,
  ),
);
const SIGN_START = ['allerg', 'asthma', 'cancer', 'diabet', 'diagnos', 'epilep', 'prescri', 'vaccin', 'pregnan', 'depress', 'antidepress', 'disabilit', 'disabled', 'bimar', 'beemar', 'medic', 'hospital', 'vitamin', 'multivit', 'probiotic', ...words('بیمار دوا وٹامن')];
// A heart attack, and supplements. "Daura" alone is also a visit, and "Omega" a watch.
const PHRASES = ['dil ka daura', 'dil ka dora', 'dil ke daure', 'دل کا دورہ', 'دل کے دورے', 'omega 3', 'fish oil', 'machli ka tel', 'مچھلی کا تیل'].map((p) => ` ${words(p).join(' ')} `);
const isMedicine = (w: string) => w.startsWith('dawa') && !w.startsWith('dawat'); // daway, dawae, dawaiyan; dawat is an invitation
// How medicines are named: amoxicillin, atorvastatin, losartan, omeprazole, metformin.
const DRUG = /(?:cillin|statin|sartan|prazole|formin|mycin|dipine|gliptin|oxetine|azepam|olol|pril|profen|triptan|thyroxine|butamol|cycline)$/;
const isDrug = (w: string) => w.length > 6 && DRUG.test(w);

/** Any sign that a text is about health. For what is kept back: a memory, a chat answer. */
export function isHealthText(text: string): boolean {
  const list = words(text);
  return list.some((w) => ASKS.has(w) || SIGNS.has(w) || isDrug(w) || isMedicine(w) || SIGN_START.some((s) => w.startsWith(s))) || PHRASES.some((p) => ` ${list.join(' ')} `.includes(p));
}

/** For what lets health out: the question itself has to say so. */
export const asksHealth = (question: string): boolean => words(question).some((w) => ASKS.has(w) || isDrug(w));

/** "What illnesses do I have?", and not "is my neighbour ill?" or "what am I allergic to?". */
export function asksHealthInGeneral(question: string): boolean {
  const list = contentWords(question);
  return list.some((w) => GENERAL.has(w)) && list.every((w) => GENERAL.has(w) || FILLER.has(w));
}
