// Finding photos in Urdu, Arabic and Roman Urdu without the network. The photo model reads English only, so each word
// of a query is looked up in the short list below and replaced by an English phrase before the search runs.

// Mirrors normalizeForSearch in packages/library-core/src/normalize.ts (marks, joiners, Arabic yeh and kaf), then
// folds a few more letter pairs that Urdu and Arabic keyboards mix up (heh forms, alef with hamza, yeh variants).
const MARKS = /[ً-ٰٟـ‌‍]/gu;

export function foldWord(text: string): string {
  const nfkc = typeof text.normalize === 'function' ? text.normalize('NFKC') : text;
  return nfkc
    .replace(MARKS, '')
    .replace(/ي/gu, 'ی')
    .replace(/ك/gu, 'ک')
    .replace(/[ىې]/gu, 'ی') // alef maksura and e-shaped yeh; barree yeh stays apart so plural -ay and -i differ
    .replace(/[هھہۃةە]/gu, 'ہ') // heh forms and teh marbuta
    .replace(/[أإٱ]/gu, 'ا') // alef with hamza above or below, alef wasla
    .toLowerCase();
}

const NON_LATIN = /[^\u0000-ɏḀ-ỿ]/u;
const hasNonLatin = (w: string) => NON_LATIN.test(w);

// "english|variant|variant": Urdu script, Arabic script where it differs, then common Roman Urdu spellings.
// A variant may be several words. A word never appears under two entries (the test checks).
const ENTRIES: string[] = [
  // Places and nature
  'beach|سمندر|ساحل|ساحل سمندر|شاطئ|بحر|samundar|samandar|samunder|sahil|sahel|sea side|seaside',
  'sea|دریا|darya|dariya|behr',
  'mountains|پہاڑ|پہاڑی|جبل|جبال|pahar|pahaar|pahad|pahari|pahaad',
  'river|ندی|نہر|نهر|nadi|nehar|nahar|nehr',
  'lake|جھیل|بحیرة|jheel|jhil|jheal|saif ul malook',
  'waterfall|آبشار|abshar|aabshar',
  'forest|جنگل|غابة|jungle|jangal|jangle',
  'desert|صحرا|ریگستان|صحراء|sehra|sahra|registan|regestan',
  'garden|باغ|باغیچہ|حديقة|bagh|baagh|baghicha|bagheecha',
  'park|پارک|park|parak',
  'field|کھیت|کھیتی|میدان|khet|khait|maidan|medan',
  'village|گاؤں|گاوں|قریہ|گاون|gaon|gaoun|gaaon|gawn|gaon dehaat|dehat|dehaat',
  'city|شہر|مدینہ|مدينة|shehar|shahar|shehr|sheher|shahr',
  'street|گلی|سڑک|شارع|gali|galli|sarak|sadak|sadaq',
  'road|راستہ|راہ|طریق|rasta|raasta|raah|rah',
  'bridge|پل|جسر|pul|bridge',
  'market|بازار|منڈی|سوق|bazaar|bazar|mandi',
  'shop|دکان|دوکان|محل|dukaan|dukan|dokan|dukkan',
  'mosque|مسجد|جامع|masjid|masjed|jamia',
  'shrine|مزار|درگاہ|مقبرہ|mazar|mazaar|dargah|darbar',
  'fort|قلعہ|قلعة|qila|qilla|kila|qila|lahore fort',
  'tomb|maqbara|maqbra',
  'school|سکول|اسکول|مدرسہ|مدرسة|school|skool|madrasa|madrasah',
  'university|یونیورسٹی|جامعہ|جامعة|university|jamiya',
  'hospital|ہسپتال|اسپتال|مستشفى|hospital|haspatal|aspatal|hospatal',
  'office|دفتر|مکتب|daftar|daftr|office',
  'home|گھر|بیت|منزل|ghar|ghr|manzil|ghar ka andar',
  'house|مکان|کوٹھی|makaan|makan|kothi',
  'room|کمرہ|غرفة|kamra|kamrah|kamre',
  'kitchen|باورچی خانہ|مطبخ|bawarchi khana|bawarchikhana|kitchen|rasoi',
  'airport|ہوائی اڈہ|مطار|hawai adda|hawai adda|airport|airport',
  'railway station|ریلوے اسٹیشن|ریلوے سٹیشن|محطة|station|railway station|railway station|rail station|stesan',
  'sunset|غروب آفتاب|غروب|سورج ڈوبنا|ghuroob|ghurub|ghuroob e aftab|suraj doobna|sooraj dubna|suraj dubna',
  'sunrise|طلوع آفتاب|طلوع|suraj nikalna|tuloo|tulu|sooraj nikalna',
  'sky|آسمان|سماء|asman|aasman|aasmaan|asmaan',
  'clouds|بادل|غيوم|badal|baadal|badlon|badlo',
  'rain|بارش|برسات|مطر|baarish|barish|barsat|baarsaat|barsaat',
  'snow|برف|برف باری|ثلج|baraf|barf|baraf bari|barfbari|barfbaari',
  'fog|دھند|کہرا|ضباب|dhund|dhuand|kohra|kohra|kuhra',
  'storm|طوفان|آندھی|عاصفة|toofan|tufan|aandhi|andhi',
  'sun|سورج|شمس|suraj|sooraj|sooraj|suraaj',
  'moon|چاند|قمر|chand|chaand|chaandni|chandni',
  'stars|تارے|ستارے|نجوم|taray|taare|sitaray|sitare|tare',
  'flowers|پھول|زہور|زهور|phool|phul|phool|phoolon|phulon',
  'tree|درخت|شجرة|شجر|darakht|darakht|derakht|darakhat|pedh',
  'grass|گھاس|عشب|ghaas|ghas',
  'rose|گلاب|ورد|gulab|gulaab',
  'leaves|پتے|پتّے|أوراق|patte|pattay|patay|pate',
  'island|جزیرہ|جزيرة|jazeera|jazira|jazeerah',
  'cave|غار|کھوہ|khoh|khoo',
  'dam|ڈیم|سد|dam|dem',
  'sand|ریت|ریتلا|رمل|ret|raet|reit',
  'sea waves|لہریں|لہر|امواج|lehrein|lehren|lehar|laher|lehriyan',
  // Events and occasions
  'wedding|شادی|نکاح|زواج|عرس|shadi|shaadi|nikah|nikkah|barat|baraat|mayun|walima|valima',
  'birthday party|سالگرہ|یوم پیدائش|عید میلاد|salgirah|salgira|salgirah party|janamdin|janam din|sal girah',
  'party|دعوت|پارٹی|حفلة|dawat|daawat|party|parti',
  'celebration|جشن|تقریب|احتفال|jashn|jashan|taqreeb|taqrib|tehwar|tahwar|tyohar',
  'festival|تہوار|میلہ|مهرجان|mela|melah|festival',
  'funeral|جنازہ|جنازة|janaza|janazah|janaaza',
  'graduation|کانووکیشن|تقسیم اسناد|convocation|konvokeshan',
  'trip|سفر|سیر|رحلة|safar|sair|tour|tafreeh|tafrih|ghumna',
  'vacation|چھٹیاں|چھٹی|عطلة|chuttiyan|chutiyan|chhutti|chutti|chuttian|chhuttiyan',
  'picnic|پکنک|پکنیک|رحلة ترفيهية|picnic|piknik|pikanik',
  'hajj|حج|حجّ|hajj|haj|hajj',
  'umrah|عمرہ|عمرة|umra|umrah|umrah',
  'kaaba|کعبہ|کعبة|کعبہ شریف|kaaba|kaba|kabah|khana kaaba|khana kaba',
  'prayer|نماز|صلاة|namaz|namaaz|salah|salat',
  'ramadan iftar|افطار|إفطار|iftar|iftaar|aftari|aftar',
  'sehri|سحری|سحور|sehri|sehari|suhoor|sehr',
  'qurbani|قربانی|أضحية|qurbani|qurbaani',
  'eid|عید|عيد|eid|eed|ied',
  'fireworks|آتش بازی|آتشبازی|ألعاب نارية|atishbazi|aatishbazi|atish bazi|fireworks',
  'cricket match|کرکٹ میچ|کرکٹ|كريكيت|cricket|kriket|cricket match',
  'football|فٹ بال|فٹبال|كرة القدم|football|futbal|futball',
  'sports|کھیل|رياضة|khel|khail|khelkood|sports',
  'concert|محفل|کنسرٹ|حفل موسيقي|mehfil|mahfil|concert|konsert|qawwali',
  'protest|احتجاج|دھرنا|مظاہرہ|ehtejaj|ehtijaj|dharna|muzahira|muzahra',
  'graduation ceremony|تقریب تقسیم|taqseem|degree ceremony',
  // Family and people
  'family|خاندان|گھر والے|فیملی|عائلة|اسرة|أسرة|family|khandan|khandaan|ghar wale|ghar walay|ghar walon|ahl e khana|ahle khana|ahlekhana',
  'mother|ماں|امی|والدة|ammi|ami|maa|maan|walida|mama|mummy|ammijaan|ami jan',
  'father|باپ|ابو|والد|ابا|abu|abbu|abba|baap|walid|papa|abbujan|abu jan|waalid',
  'brother|بھائی|اخ|أخ|bhai|bhaai|bhayya|bhaiya|bhaijaan|bhai jan|bhaijan',
  'sister|بہن|اخت|أخت|behan|behn|bahan|baji|api|aapa|apa|baaji',
  'grandfather|دادا|نانا|جد|dada|nana|dadajan|nanajan|dada jan|nana jan',
  'grandmother|دادی|نانی|جدة|dadi|nani|dadijan|nanijan|dadi jan|nani jan',
  'uncle|چچا|ماموں|خالو|پھوپھا|عم|خال|chacha|chachu|mamoon|mamu|khaloo|khalu|phupha|phoopha|phuphaa',
  'aunt|چچی|مامی|خالہ|پھوپھی|عمة|خالة|chachi|mumani|mami|khala|khalla|phuphi|phoophi|phuppi',
  'cousin|کزن|ابن عم|cousin|cousins|kazin|kazan|chachazad|mamuzad|khalazad|phupizad|chachazaad',
  'son|بیٹا|ابن|beta|betta|puttar|putar',
  'daughter|بیٹی|بنت|beti|bitiya|betiyan|bitya',
  'children|بچے|اطفال|اولاد|bachay|bachche|bachey|bachche|bachon|bache|aulad',
  'baby|بچہ|طفل|رضیع|bacha|bachha|bachi|bachchi|munna|munni|nanha|nanhi',
  'wife|بیوی|زوجة|biwi|bivi|begum|zauja',
  'husband|شوہر|خاوند|زوج|shohar|shauhar|khawand|mian|miyan|miya',
  'friends|دوست|دوستوں|احباب|اصدقاء|dost|dosto|doston|dostan|yaar|yar|yaaron|yaron',
  'people|لوگ|ناس|logon|awam|awaam',
  'man|آدمی|مرد|رجل|aadmi|admi|mard|banda',
  'woman|عورت|خاتون|امرأة|aurat|orat|khatoon|khatun|lady',
  'boy|لڑکا|لڑکے|ولد|larka|larkay|ladka|ladke|launda',
  'girl|لڑکی|لڑکیاں|larki|larkiyan|ladki|ladkiyan|laundiya',
  'couple|جوڑا|جوڑی|زوجان|jora|joda|jodi|jorey',
  'group photo|گروپ فوٹو|گروپ|اجتماعی تصویر|group photo|gruop|gruhp|samoohi tasveer|samuhi tasveer',
  'selfie|سیلفی|صورة ذاتية|selfie|selfi|selfy',
  'portrait|پورٹریٹ|چہرہ|chehra|chehrah|chehre|portrait',
  'smile|مسکراہٹ|مسکرانا|ابتسامة|muskurahat|muskurahut|muskurana|muskaan|muskan',
  'teacher|استاد|ٹیچر|معلم|ustad|ustaad|teacher|muallim|ustani|ustaani',
  'students|طالب علم|طلباء|طلبہ|طلاب|talib e ilm|talibe ilm|talib ilm|talba|talaba|talibilm|students|shagird',
  'soldier|فوجی|سپاہی|جندي|fauji|faujee|sipahi|sepahi|fouji',
  'doctor|ڈاکٹر|طبیب|طبيب|doctor|daktar|dactar|tabeeb|tabib|hakeem',
  'old man|بوڑھا|بزرگ|بابا|بوڑھے|burha|boorha|buzurg|buzurag|baba|buddha|buddhay',
  // Animals
  'cat|بلی|بلّی|قط|billi|bili|biliyan|billiyan|bilee',
  'dog|کتا|کلب|kutta|kuta|kutay|kutte|kuttay',
  'horse|گھوڑا|حصان|ghora|ghoda|ghorey|ghode|ghoray',
  'cow|گائے|بقرة|gaay|gai|gaaye|gaaey',
  'buffalo|بھینس|جاموس|bhains|bhens|bhainsa|bhaense',
  'goat|بکری|بکرا|ماعز|bakri|bakra|bakray|bakre',
  'sheep|بھیڑ|خروف|bheer|bher|bhair|bhaid',
  'camel|اونٹ|جمل|ooont|oont|unth|unt|oonth',
  'elephant|ہاتھی|فیل|hathi|haathi|haati',
  'lion|شیر|أسد|sher|sheer|babar sher',
  'tiger|چیتا|نمر|cheeta|chita|cheetah',
  'monkey|بندر|قرد|bandar|bander|bandarr|bandor',
  'bird|پرندہ|چڑیا|طائر|parinda|parindah|chirya|chiriya|chidiya|chirhiya|chiria',
  'birds|پرندے|چڑیاں|طيور|parinday|parindey|parinde|chiryan|chiriyan|chidiyan',
  'parrot|طوطا|ببغاء|tota|tuta|toota|tootey|totay',
  'pigeon|کبوتر|حمامة|kabootar|kabutar|kabuter|kaboter',
  'peacock|مور|طاووس|mor|moar|tawoos|tavoos',
  'fish|مچھلی|سمک|machli|machhli|machhi|machi|machliyan',
  'butterfly|تتلی|فراشة|titli|titliyan',
  'snake|سانپ|ثعبان|saanp|sanp|saap|saanpp|sampp',
  'rabbit|خرگوش|ارنب|khargosh|khargoush|khargosh',
  'deer|ہرن|غزال|hiran|haran|hirn',
  'chicken|مرغی|مرغ|دجاجة|murghi|murgi|murgha|murga|murghay',
  'duck|بطخ|بط|batakh|batak|battakh|batakh',
  'donkey|گدھا|حمار|gadha|gadhaa|gadha|gadhay',
  'bear|ریچھ|دب|reechh|rechh|reech',
  'wolf|بھیڑیا|ذئب|bheriya|bhediya|bherya|bhediyaa',
  'fox|لومڑی|ثعلب|lomri|lomdi|lomari|lomdee',
  'frog|مینڈک|ضفدع|mendak|mendhak|mandak',
  'ants|چیونٹی|چیونٹیاں|نمل|cheeonti|chioonti|cheonti|chiyonti|chionti',
  'owl|الو|بوم|ullu|ulloo|ullo|ullu',
  'crow|کوا|غراب|kauwa|kawa|kauwwa|kowa',
  'pets|پالتو جانور|پالتو|حیوان أليف|paltu|paltu janwar|palto janwar',
  'animals|جانور|حیوان|حيوانات|janwar|janvar|janawar|haiwan|haiwaan',
  // Food and drink
  'food|کھانا|کھانے|طعام|أكل|khana|khaana|khane|khaney|khanay',
  'rice|چاول|ارز|رز|chawal|chaawal|chaval|chawl',
  'biryani|بریانی|برياني|biryani|biriyani|biryaani|briyani|beriyani',
  'bread|روٹی|خبز|roti|naan|naan|nan|chapati|chapatti|paratha',
  'naan|نان|نان روٹی|tandoori roti|tandoor',
  'tea|چائے|شاہ|شای|chai|chaay|chaye|chay|chae',
  'coffee|کافی|قهوة|coffee|kofi|kaafi|kafi',
  'milk|دودھ|حليب|doodh|dudh|dood',
  'water|پانی|ماء|pani|paani|paanee',
  'juice|جوس|عصیر|عصير|juice|jooss',
  'fruit|پھل|فاكهة|phal|phul phal|phalon|fruit',
  'mango|آم|مانجو|mango|aam|aaam|aamm|amm',
  'apple|سیب|تفاح|seb|saib|saeb',
  'banana|کیلا|موز|kela|kelah|kele|kaila',
  'orange|مالٹا|سنگترہ|برتقال|malta|maltaa|sangtara|santra|santara',
  'grapes|انگور|عنب|angoor|angur|angoor',
  'watermelon|تربوز|بطيخ|tarbooz|tarbuz|tarbuj|tarbooj',
  'melon|خربوزہ|شمام|kharbooza|kharbuza|kharbuja|kharbooja',
  'dates|کھجور|تمر|khajoor|khajur|khajoor|khajoora',
  'pomegranate|انار|رمان|anaar|anar',
  'vegetables|سبزی|سبزیاں|خضروات|sabzi|sabzee|sabziyan|sabziyaan',
  'potato|آلو|بطاطس|aloo|alu|aaloo',
  'tomato|ٹماٹر|طماطم|tamatar|tamaatar|tamater',
  'onion|پیاز|بصل|pyaz|piyaz|pyaaz|pyaj',
  'chilli|مرچ|مرچی|فلفل|mirch|mirchi|mirchein',
  'meat|گوشت|لحم|gosht|gosht|goshat|gost',
  'beef|بڑا گوشت|لحم بقر|bara gosht|barra gosht',
  'mutton|بکرے کا گوشت|لحم ضأن|chhota gosht|bakre ka gosht|mutton',
  'kebab|کباب|کباب|kebab|kabab|kabaab|seekh kabab|seekh kebab|chapli kabab',
  'karahi|کڑاہی|کراہی|karahi|karhai|karahee|karai',
  'nihari|نہاری|نهاري|nihari|nehari|nihaari',
  'haleem|حلیم|حليم|haleem|halim|haleem',
  'samosa|سموسہ|سمبوسة|samosa|samosay|samosey|samose|samosas',
  'pakora|پکوڑے|پکوڑا|pakora|pakoray|pakore|pakoda',
  'sweets|مٹھائی|حلویات|mithai|mithaai|mithaiyan|mithaiyaan',
  'cake|کیک|کعک|cake|kek|keik',
  'ice cream|آئس کریم|بوظة|ice cream|icecream|aiskareem|aiskrim|ais cream',
  'breakfast|ناشتہ|ناشتا|فطور|nashta|nashta|naashta|nashtah|nashtaa',
  'lunch|دوپہر کا کھانا|غداء|dopahar ka khana|lunch|dupahar ka khana',
  'dinner|رات کا کھانا|عشاء|raat ka khana|dinner|raat ka khaana',
  'restaurant|ریسٹورنٹ|ہوٹل|مطعم|restaurant|resturant|hotel|dhaba|dhabba|hotal',
  'barbecue|بار بی کیو|باربیکیو|مشويات|bbq|barbecue|barbeque|bar be que|bar b q',
  'dessert|میٹھا|حلوى|meetha|mitha|halwa|halwa|kheer|kheer',
  'pizza|پیزا|بيتزا|pizza|piza|peeza',
  'burger|برگر|برجر|burger|burgar|bargar',
  'egg|انڈا|بيضة|anda|ande|anday|aanda|aanday',
  'cooking|کھانا پکانا|پکانا|طبخ|khana pakana|pakana|pakaana|pakwan|pakwaan',
  // Vehicles
  'car|گاڑی|کار|سيارة|gari|gaari|gadi|gaadi|gaarri|car|motorcar|motar|moter|motor car',
  'bike|موٹر سائیکل|بائیک|دراجة نارية|motorcycle|motorbike|motorsycle|bike|baik|motorsaikal|motar saikal|motor cycle|motorsaikil',
  'bicycle|سائیکل|دراجة|cycle|saikal|saikil|sicycle|cycle|bicycle',
  'bus|بس|حافلة|bus|minibus|wagon',
  'truck|ٹرک|شاحنة|truck|trak|truk|lorry|lori',
  'train|ریل گاڑی|ٹرین|قطار|train|rail|rail gari|rail gaari|railgari|trayn|rail gadi',
  'aeroplane|ہوائی جہاز|جہاز|طائرة|jahaz|jahaaz|hawai jahaz|hawaee jahaz|aeroplane|airplane|plane|hawai jahaz',
  'boat|کشتی|قارب|سفينة|kashti|kishti|kashtee|naav|shikara',
  'ship|بحری جہاز|بحری|baḥri jahaz|behri jahaz|bahri jahaz|samundri jahaz',
  'rickshaw|رکشہ|رکشا|ريكشا|rickshaw|rikshaw|rikshah|rikshay|riksha|chingchi|chingchee',
  'taxi|ٹیکسی|تاکسی|سيارة أجرة|taxi|teksi|cab',
  'tractor|ٹریکٹر|جرار|tractor|trakter|traktar|trector',
  'cart|ٹانگہ|ریڑھی|عربة|tanga|taanga|rehri|rehra|rehdi|gaadi cart',
  'helicopter|ہیلی کاپٹر|مروحية|helicopter|helicopter|helikoptar|helikopter',
  'ambulance|ایمبولینس|اسعاف|ambulance|ambulans|ambulance',
  'traffic|ٹریفک|ازدحام|traffic|trafik|trafic',
  // Home and objects
  'phone|فون|موبائل|هاتف|phone|fon|mobile|mobail|moobile|mobile phone',
  'computer|کمپیوٹر|حاسوب|computer|kampyootar|computar|kampyutar|laptop',
  'camera|کیمرہ|کیمرا|كاميرا|camera|kamera|kaimra|camra|kaimra',
  'book|کتاب|کتابیں|کتب|كتاب|kitab|kitaab|kitabein|kitaben|kutub|kitabain',
  'pen|قلم|پین|qalam|kalam|pen',
  'clock|گھڑی|ساعة|ghari|ghadi|ghaRi',
  'bed|بستر|پلنگ|سرير|bistar|bistaar|palang|palung|charpai|charpayi',
  'chair|کرسی|كرسي|kursi|kursee|kursiyan',
  'table|میز|طاولة|mez|maiz|meyz|table',
  'door|دروازہ|باب|darwaza|darwazah|darwaaza|darvaza',
  'window|کھڑکی|نافذة|khirki|khidki|kharki|khirkee',
  'television|ٹی وی|ٹیلیویژن|تلفاز|tv|ti vi|television|tv screen',
  'gift|تحفہ|تحائف|ہدیہ|هدية|tohfa|tohfah|tuhfa|tohfay|tohfe|hadiya|hadia|gift|salami',
  'money|پیسے|روپے|رقم|مال|paisay|paise|paisa|rupay|rupaye|rupee|rupya|raqam',
  'clothes|کپڑے|لباس|ملابس|kapray|kapre|kapde|libas|libaas|kapra',
  'shoes|جوتے|جوتا|حذاء|jootay|joote|joota|jute|juta|jooti',
  'flag|جھنڈا|پرچم|علم|jhanda|jhandaa|jhanday|parcham|parchum',
  'lamp|چراغ|دیا|مصباح|charagh|chiragh|diya|deya|chirag',
  'candle|موم بتی|شمع|mombatti|mom batti|shama|shamma',
  'bag|بیگ|تھیلا|حقیبة|bag|thaila|thaela|baig',
  'umbrella|چھتری|مظلة|chhatri|chatri|chhatree|chhata',
  'guitar|گٹار|جیتار|guitar|gitar|gittar',
  'toy|کھلونا|کھلونے|لعبة|khilona|khilauna|khilone|khilonay|khilaunay',
  'carpet|قالین|دری|سجادة|qaleen|kaleen|dari|dree|gaalen',
  // Clothes and culture
  'shalwar kameez|شلوار قمیض|شلوار قمیص|shalwar kameez|shalwar qameez|shalwar kamiz|shalwar kameez|salwar kameez|shalwarkameez',
  'dupatta|دوپٹہ|حجاب|dupatta|dupata|dupattah|dopatta|dopata',
  'kurta|کرتا|کرتہ|kurta|kurtah|kurte|kurtay',
  'sherwani|شیروانی|sherwani|sherwaani|sherwanee',
  'turban|پگڑی|عمامة|pagri|pagree|pugri|pagdi|turban',
  'jewellery|زیور|گہنے|مجوهرات|zewar|zaiwar|zewarat|jewellery|jewelry|gehne|gahne',
  'henna|مہندی|حناء|mehndi|mehendi|mehandi|heena',
  'bangles|چوڑیاں|چوڑی|اساور|choriyan|chooriyan|churiyan|chorian|churian',
  'wedding dress|دلہن|عروس|dulhan|dulhun|dulhin|bride|dulhan ka joda',
  'groom|دولہا|عريس|dulha|dulhaa|dulhe|dulhay',
  'art|فن|آرٹ|فنون|fun|art|aart',
  'painting|پینٹنگ|مصوری|مصورة|painting|paintings|taswir|tasveer kashi|mussawari|musawwari',
  'calligraphy|خطاطی|خط|khattati|khattaati|khatati|khat',
  'old|پرانا|قدیم|پرانی|purana|purani|puraney|puranay|qadeem|qadim|puranee',
  'night|رات|ليل|raat|raath|raaat|shab',
  'day|دن|يوم',
  'morning|صبح|صباح|subah|subha|subh|savera|sawera',
  'evening|شام|مساء|shaam|sham|shaaam',
  'winter|سردی|سردیاں|جاڑا|شتاء|sardi|sardiyan|jaara|jada|jara|sardiyaan',
  'summer|گرمی|گرمیاں|صيف|garmi|garmiyan|garmee|garmiyaan',
  'spring|بہار|ربیع|bahar|baharr|bahaar',
  'autumn|خزاں|خریف|khizan|khizaan|khazan|patjhar|patjhad',
  'blue sky|نیلا آسمان|نیلگوں|neela aasman|neela asman|neela asmaan',
  // Colours
  'red|لال|سرخ|احمر|laal|lal|surkh|surakh',
  'blue|نیلا|نیلی|ازرق|neela|neeli|nila|nili|aasmani|asmani',
  'green|ہرا|ہری|سبز|اخضر|hara|hari|haraa|sabz|sabaz',
  'yellow|پیلا|پیلی|زرد|اصفر|peela|peeli|pila|pili|zard',
  'white|سفید|سفيد|ابیض|safaid|safed|safaid|safeid',
  'black|کالا|کالی|سیاہ|اسود|kala|kali|kaala|siyah|siyaah|kaali',
  'pink|گلابی|وردي|gulabi|gulaabi|gulabee',
  'orange colour|نارنجی|برتقالی|narangi|narangee',
  'purple|جامنی|بنفشی|jamni|jaamni|banafshi|banafshai',
  'brown|بھورا|بھوری|بنی|bhoora|bhura|bhoori|bhuri|bunni',
  'grey|سرمئی|رمادي|surmai|surmayi|khaki|rakh|raakh',
  'golden|سنہری|سنہرا|ذهبي|sunehri|sunehra|sunehre|golden',
  // Misc common photo words
  'photos|تصویریں|تصاویر|صور|tasveeren|tasveerein|tasweerain|tasveerain|tasvirein|tasweerein|tasveerien',
  'photo|تصویر|فوٹو|صورة|tasveer|tasweer|tasvir|foto|pic|pics|picture|pictures',
  'video|ویڈیو|فیڈیو|فيديو|video|vedio|video|viedo',
  'scenery|منظر|مناظر|نظارہ|منظر طبیعی|manzar|manzaar|nazara|nazaara|nazare|manazir|nazaray',
  'valley|وادی|وادي|wadi|vadi|waadi',
  'northern areas|شمالی علاقے|شمالی علاقہ جات|shumali ilaqe|shumali ilaqay|shumali ilaaqa|northern',
  'swimming|تیراکی|سباحة|tairaki|tairaaki|tairna|swimming|tairaakee',
  'cycling|سائیکلنگ|cycling|cyclin',
  'running|دوڑ|دوڑنا|جري|daud|dour|daurna|doud',
  'gym|جم|ورزش|نادي رياضي|gym|warzish|varzish|warzesh',
  'yoga|یوگا|yoga|yoga|yog',
  'camping|کیمپنگ|تخييم|camping|kamping|camp|khema|khaima',
  'fishing|مچھلی پکڑنا|صيد السمك|machli pakarna|machhli pakarna|fishing',
  'prayer mat|جا نماز|جانماز|سجادة صلاة|jaynamaz|janamaz|janamaaz|jai namaz|jainamaz',
  'quran|قرآن|قران|مصحف|quran|kuran|qurran|quraan|quraan|koran|quraan shareef|quran shareef',
  'milad|میلاد|مولد|milad|meelad|milaad',
  'naat|نعت|naat|naat|naatkhwani',
  'night sky|رات کا آسمان|سماء الليل|raat ka aasman|raat ka asman',
  'garden flowers|پھولوں کا باغ|phoolon ka bagh',
  'screenshot|اسکرین شاٹ|سکرین شاٹ|لقطة شاشة|screenshot|screen shot|skreen shot|skrin shot',
  'document|دستاویز|کاغذ|مستند|dastawez|dastaveez|kaghaz|kagaz|document',
  'receipt|رسید|پرچی|إيصال|raseed|rasid|parchi|parchee|receipt',
  'cnic|شناختی کارڈ|شناخت|بطاقة|shanakhti card|shanakhti|cnic|nic|id card',
  'passport|پاسپورٹ|جواز سفر|passport|paasport|pasport',
  'handwriting|ہاتھ کی لکھائی|لکھائی|خط يد|likhai|likhaai|likhayi',
  // Fillers: words that mean "photos of / in / from" and carry no picture
  '|کی|کا|کے|کو|سے|میں|پر|اور|والی|والا|والے|ہوئی|ہوا|ہوئے|ہے|ہیں|کیا|کوئی|مجھے|دکھاؤ|دکھائیں|دکھاو|دکھا|ڈھونڈو|تلاش|لگائی|لگائے|لے|لی|لیں|وغیرہ|متعلق|کے بارے|بارے|ki|ka|ke|ko|se|mein|mai|ki wali|wali|wala|wale|aur|hui|hua|hue|hai|hain|dikhao|dikhaye|dikhayen|dikha|dhoondo|dhundo|talash|mujhe|meri|mera|mere|hamari|hamara|hamare|ka sath|ke sath|ke saath|sath|saath|ki tasveeren|ki tasveer|ke tasveeren|ki taswiren|ke bare mein|ke baare mein|ke baray mein|baray mein|bare mein|baare mein|ya|wali tasveer|walay|walay|ke pas|ke paas|tak|jo|jis|jisme|jismein|ghoom|ghooma|ghoomne|ghoomna|gaya|gayi|gaye|thi|tha|the',
];

const ELIDE = /^$/;

// word -> English, built once. A phrase is looked up longest first, up to three words.
const EXACT = new Map<string, string>();
const LOOSE = new Map<string, string>();
export const MAX_PHRASE_WORDS = 3;

// Roman Urdu is spelled many ways, so a looser spelling (doubled letters and the vowel pairs squeezed) also matches,
// but only for words of four letters or more so a short English word is not taken for a Roman Urdu one.
export function looseSpelling(word: string): string {
  return word.toLowerCase().replace(/(.)\1+/gu, '$1').replace(/h(?=\b|$)/gu, '');
}

for (const line of ENTRIES) {
  const [english, ...variants] = line.split('|');
  for (const v of variants) {
    const key = foldWord(v).replace(/\s+/gu, ' ').trim();
    if (!key) continue;
    if (!EXACT.has(key)) EXACT.set(key, english);
    if (!hasNonLatin(key) && key.length >= 4 && !LOOSE.has(looseSpelling(key))) LOOSE.set(looseSpelling(key), english);
  }
}

export const WORD_LIST_SIZE = EXACT.size;
export function wordEntries(): string[] { return ENTRIES; }

function lookup(phrase: string): string | undefined {
  const hit = EXACT.get(phrase);
  if (hit !== undefined) return hit;
  return !hasNonLatin(phrase) && phrase.length >= 4 ? LOOSE.get(looseSpelling(phrase)) : undefined;
}

export interface EnglishQuery {
  /** The query worded in English for the photo model. */
  text: string;
  /** Words in Urdu or Arabic script that are not in the list. */
  dropped: string[];
  /** Plain advice when nothing was left to search for, else null. */
  hint: string | null;
}

export const NOTHING_LEFT_HINT = 'Try another word, or English.';

const SPLIT = /[\s\u060C\u061B\u061F\u06D4,;:.!?()"\u201C\u201D]+/u;

/**
 * Maps each word of a typed query to English: Urdu script, Arabic script and common Roman Urdu spellings are
 * replaced from the list; other Latin words stay as typed; Urdu or Arabic words that are not in the list are
 * dropped. The hint is set only when something was dropped and nothing is left.
 */
export function englishQuery(text: string): EnglishQuery {
  const words = foldWord(text).split(SPLIT).filter(Boolean);
  const out: string[] = [];
  const dropped: string[] = [];
  for (let i = 0; i < words.length;) {
    let hit: string | undefined;
    let used = 1;
    for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 1 && hit === undefined; n--) {
      hit = lookup(words.slice(i, i + n).join(' '));
      if (hit !== undefined) used = n;
    }
    if (hit !== undefined) { if (!ELIDE.test(hit)) out.push(hit); } else if (hasNonLatin(words[i])) dropped.push(words[i]);
    else out.push(words[i]);
    i += used;
  }
  const result = out.join(' ').replace(/\s+/gu, ' ').trim();
  return { text: result, dropped, hint: !result && dropped.length ? NOTHING_LEFT_HINT : null };
}
