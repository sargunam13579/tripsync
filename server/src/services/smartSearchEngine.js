const { getDistanceKm } = require('./meetingPointAlgorithm');

// ---------------------------------------------------------------------------
// 1. Tamil Unicode -> Latin Transliterator
// ---------------------------------------------------------------------------
const TAMIL_VOWELS = {
  '\u0B85': 'a',  // அ
  '\u0B86': 'aa', // ஆ
  '\u0B87': 'i',  // இ
  '\u0B88': 'ee', // ஈ
  '\u0B89': 'u',  // உ
  '\u0B8A': 'oo', // ஊ
  '\u0B8E': 'e',  // எ
  '\u0B8F': 'e',  // ஏ
  '\u0B90': 'ai', // ஐ
  '\u0B92': 'o',  // ஒ
  '\u0B93': 'o',  // ஓ
  '\u0B94': 'au', // ஔ
  '\u0B83': 'h'   // ஃ
};

const TAMIL_CONSONANTS = {
  '\u0B95': 'k',  // க
  '\u0B99': 'ng', // ங
  '\u0B9A': 'c',  // ச
  '\u0B9E': 'nj', // ஞ
  '\u0B9F': 't',  // ட
  '\u0BA3': 'n',  // ண
  '\u0BA4': 't',  // த
  '\u0BA8': 'n',  // ந
  '\u0BA9': 'n',  // ன
  '\u0BAA': 'p',  // ப
  '\u0BAE': 'm',  // ம
  '\u0BAF': 'y',  // ய
  '\u0BB0': 'r',  // ர
  '\u0BB1': 'r',  // ற
  '\u0BB2': 'l',  // ல
  '\u0BB3': 'l',  // ள
  '\u0BB4': 'zh', // ழ
  '\u0BB5': 'v',  // வ
  '\u0B9C': 'j',  // ஜ
  '\u0BB7': 'sh', // ஷ
  '\u0BB8': 's',  // ஸ
  '\u0BB9': 'h'   // ஹ
};

const TAMIL_VOWEL_SIGNS = {
  '\u0BBE': 'a',  // ா
  '\u0BBF': 'i',  // ி
  '\u0BC0': 'ee', // ீ
  '\u0BC1': 'u',  // ு
  '\u0BC2': 'oo', // ூ
  '\u0BC6': 'e',  // ெ
  '\u0BC7': 'e',  // ே
  '\u0BC8': 'ai', // ை
  '\u0BCA': 'o',  // ொ
  '\u0BCB': 'o',  // ோ
  '\u0BCC': 'au'  // ௌ
};

const TAMIL_PULLI = '\u0BCD'; // ்

function transliterateTamilToLatin(text) {
  if (!text) return '';
  const input = String(text);
  // Fast path if no Tamil characters present
  if (!/[\u0B80-\u0BFF]/.test(input)) return input;

  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    // Special conjunct க்ஷ -> ksh
    if (ch === '\u0B95' && next === TAMIL_PULLI && input[i + 2] === '\u0BB7') {
      out += 'ksh';
      i += 2;
      if (input[i + 1] === TAMIL_PULLI) {
        i += 1;
      } else if (TAMIL_VOWEL_SIGNS[input[i + 1]]) {
        out += TAMIL_VOWEL_SIGNS[input[i + 1]];
        i += 1;
      } else {
        out += 'a';
      }
      continue;
    }

    if (TAMIL_CONSONANTS[ch]) {
      let cons = TAMIL_CONSONANTS[ch];
      // Context-friendly 'ச' mapping at word start/double for Tamil city names (e.g. சென்னை -> chennai, திருச்சி -> tiruchi)
      if (ch === '\u0B9A' && (i === 0 || input[i - 1] === ' ' || input[i - 1] === TAMIL_PULLI)) {
        cons = 'ch';
      }
      if (next === TAMIL_PULLI) {
        out += cons;
        i += 1;
      } else if (TAMIL_VOWEL_SIGNS[next]) {
        out += cons + TAMIL_VOWEL_SIGNS[next];
        i += 1;
      } else {
        out += cons + 'a';
      }
      continue;
    }

    if (TAMIL_VOWELS[ch]) {
      out += TAMIL_VOWELS[ch];
      continue;
    }

    if (TAMIL_VOWEL_SIGNS[ch]) {
      out += TAMIL_VOWEL_SIGNS[ch];
      continue;
    }

    if (ch === TAMIL_PULLI) continue;
    out += ch;
  }

  return out
    .replace(/\bmaturai\b/gi, 'madurai')
    .replace(/\bchennai\b/gi, 'chennai')
    .replace(/\btiruchchi\b/gi, 'tiruchi')
    .replace(/\bkoyamputtur\b/gi, 'coimbatore')
    .replace(/\bputuchcheri\b/gi, 'puducherry')
    .replace(/\bputucceri\b/gi, 'puducherry')
    .replace(/\bvelur\b/gi, 'vellore')
    .replace(/\bcalam\b/gi, 'salem')
    .replace(/\bchalam\b/gi, 'salem')
    .replace(/\berotu\b/gi, 'erode')
    .replace(/\btancavur\b/gi, 'thanjavur')
    .replace(/\btanchavur\b/gi, 'thanjavur')
    .replace(/\bkanchipuram\b/gi, 'kanchipuram')
    .replace(/\bkanjipuram\b/gi, 'kanchipuram');
}

// ---------------------------------------------------------------------------
// 2. Typo Cleanup & Phonetic Normalization
// ---------------------------------------------------------------------------
const TYPO_REPLACEMENTS = [
  [/\bstaion\b/gi, 'station'],
  [/\bstaton\b/gi, 'station'],
  [/\brailwy\b/gi, 'railway'],
  [/\brailwaystaion\b/gi, 'railway station'],
  [/\barport\b/gi, 'airport'],
  [/\bairpot\b/gi, 'airport'],
  [/\bhotl\b/gi, 'hotel'],
  [/\bresturant\b/gi, 'restaurant'],
  [/\brestraunt\b/gi, 'restaurant'],
  [/\brestarent\b/gi, 'restaurant'],
  [/\bhospitl\b/gi, 'hospital'],
  [/\bhospitel\b/gi, 'hospital'],
  [/\bpetrl\b/gi, 'petrol'],
  [/\bpertol\b/gi, 'petrol'],
  [/\btempl\b/gi, 'temple'],
  [/\btempel\b/gi, 'temple'],
  [/\bbeech\b/gi, 'beach'],
  [/\bbustand\b/gi, 'bus stand'],
  [/\bbusstnd\b/gi, 'bus stand'],
  [/\bjunshin\b/gi, 'junction'],
  [/\bjn\b/gi, 'junction'],
  [/\bphrmacy\b/gi, 'pharmacy']
];

function cleanTypos(raw) {
  let out = String(raw || '').trim().replace(/\s+/g, ' ');
  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function normalizeToken(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticKey(str) {
  const cleaned = normalizeToken(str).replace(/\s+/g, '');
  if (!cleaned) return '';
  return cleaned
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/ch/g, 'c')
    .replace(/sh/g, 's')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/oo/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/aa/g, 'a')
    .replace(/ai/g, 'i')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

// ---------------------------------------------------------------------------
// 3. Curated Tamil Nadu & India Gazetteer (Zero-latency offline + fuzzy anchor)
// ---------------------------------------------------------------------------
const GAZETTEER = [
  // Major Tamil Nadu Cities & Districts
  { id: 'gz-chennai', name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, category: 'city', importance: 100, aliases: ['madras', 'chenai', 'chennai city', 'சென்னை', 'cennai', 'maa'] },
  { id: 'gz-coimbatore', name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lng: 76.9558, category: 'city', importance: 94, aliases: ['kovai', 'coimbature', 'coimbator', 'cbe', 'கோயம்புத்தூர்', 'கோவை', 'koyamputtur', 'kovai city'] },
  { id: 'gz-trichy', name: 'Tiruchirappalli', state: 'Tamil Nadu', lat: 10.7905, lng: 78.7047, category: 'city', importance: 92, aliases: ['trichy', 'tiruchi', 'tiruchirapalli', 'trichirappalli', 'tiruchy', 'திருச்சி', 'திருச்சிராப்பள்ளி', 'try'] },
  { id: 'gz-madurai', name: 'Madurai', state: 'Tamil Nadu', lat: 9.9252, lng: 78.1198, category: 'city', importance: 95, aliases: ['madura', 'maduri', 'madhurai', 'maturai', 'மதுரை', 'mdu', 'madurai city'] },
  { id: 'gz-puducherry', name: 'Puducherry', state: 'Puducherry', lat: 11.9416, lng: 79.8083, category: 'city', importance: 93, aliases: ['pondy', 'pondi', 'pondicherry', 'pondichery', 'puduchery', 'புதுச்சேரி', 'பாண்டிச்சேரி', 'putucceri', 'putuchcheri'] },
  { id: 'gz-vellore', name: 'Vellore', state: 'Tamil Nadu', lat: 12.9165, lng: 79.1325, category: 'city', importance: 85, aliases: ['velore', 'vellur', 'velur', 'வேலூர்'] },
  { id: 'gz-salem', name: 'Salem', state: 'Tamil Nadu', lat: 11.6643, lng: 78.1460, category: 'city', importance: 87, aliases: ['selam', 'salm', 'சேலம்'] },
  { id: 'gz-erode', name: 'Erode', state: 'Tamil Nadu', lat: 11.3410, lng: 77.7172, category: 'city', importance: 84, aliases: ['erod', 'erotu', 'ஈரோடு'] },
  { id: 'gz-tirunelveli', name: 'Tirunelveli', state: 'Tamil Nadu', lat: 8.7139, lng: 77.7567, category: 'city', importance: 85, aliases: ['nellai', 'thirunelveli', 'tinelveli', 'திருநெல்வேலி', 'நெல்லை'] },
  { id: 'gz-thoothukudi', name: 'Thoothukudi', state: 'Tamil Nadu', lat: 8.7642, lng: 78.1348, category: 'city', importance: 83, aliases: ['tuticorin', 'thoothukudy', 'tutucorin', 'தூத்துக்குடி'] },
  { id: 'gz-thanjavur', name: 'Thanjavur', state: 'Tamil Nadu', lat: 10.7870, lng: 79.1378, category: 'city', importance: 86, aliases: ['tanjore', 'thanjore', 'tanjavur', 'தஞ்சாவூர்', 'tancavur'] },
  { id: 'gz-kumbakonam', name: 'Kumbakonam', state: 'Tamil Nadu', lat: 10.9602, lng: 79.3845, category: 'city', importance: 78, aliases: ['kumbakkonam', 'kudanthai', 'கும்பகோணம்'] },
  { id: 'gz-kanchipuram', name: 'Kanchipuram', state: 'Tamil Nadu', lat: 12.8342, lng: 79.7036, category: 'city', importance: 84, aliases: ['kanchi', 'kancheepuram', 'kanjipuram', 'காஞ்சிபுரம்'] },
  { id: 'gz-tiruppur', name: 'Tiruppur', state: 'Tamil Nadu', lat: 11.1085, lng: 77.3411, category: 'city', importance: 84, aliases: ['tirupur', 'thiruppur', 'thirupur', 'திருப்பூர்'] },
  { id: 'gz-dindigul', name: 'Dindigul', state: 'Tamil Nadu', lat: 10.3673, lng: 77.9803, category: 'city', importance: 80, aliases: ['dindukal', 'dindugal', 'திண்டுக்கல்'] },
  { id: 'gz-karur', name: 'Karur', state: 'Tamil Nadu', lat: 10.9601, lng: 78.0766, category: 'city', importance: 78, aliases: ['karoor', 'கரூர்'] },
  { id: 'gz-hosur', name: 'Hosur', state: 'Tamil Nadu', lat: 12.7409, lng: 77.8253, category: 'city', importance: 82, aliases: ['hosoor', 'osoor', 'ஓசூர்'] },
  { id: 'gz-nagercoil', name: 'Nagercoil', state: 'Tamil Nadu', lat: 8.1833, lng: 77.4119, category: 'city', importance: 79, aliases: ['nagarkoil', 'nagerkoil', 'நாகர்கோவில்'] },
  { id: 'gz-kanyakumari', name: 'Kanyakumari', state: 'Tamil Nadu', lat: 8.0883, lng: 77.5385, category: 'sights', importance: 88, aliases: ['kanniyakumari', 'cape comorin', 'கன்னியாகுமரி'] },
  { id: 'gz-rameswaram', name: 'Rameswaram', state: 'Tamil Nadu', lat: 9.2876, lng: 79.3129, category: 'sights', importance: 86, aliases: ['rameshwaram', 'rameswaram temple', 'ராமேஸ்வரம்'] },
  { id: 'gz-cuddalore', name: 'Cuddalore', state: 'Tamil Nadu', lat: 11.7480, lng: 79.7714, category: 'city', importance: 78, aliases: ['kadalur', 'cudalur', 'கடலூர்'] },
  { id: 'gz-villupuram', name: 'Villupuram', state: 'Tamil Nadu', lat: 11.9401, lng: 79.4861, category: 'city', importance: 78, aliases: ['viluppuram', 'vilupuram', 'விழுப்புரம்'] },
  { id: 'gz-chidambaram', name: 'Chidambaram', state: 'Tamil Nadu', lat: 11.3992, lng: 79.6935, category: 'city', importance: 79, aliases: ['chidambarm', 'thillai', 'சிதம்பரம்'] },
  { id: 'gz-nagapattinam', name: 'Nagapattinam', state: 'Tamil Nadu', lat: 10.7672, lng: 79.8449, category: 'city', importance: 75, aliases: ['nagai', 'nagapatinam', 'நாகப்பட்டினம்'] },
  { id: 'gz-pollachi', name: 'Pollachi', state: 'Tamil Nadu', lat: 10.6609, lng: 77.0048, category: 'city', importance: 76, aliases: ['polachi', 'பொள்ளாச்சி'] },
  { id: 'gz-sivakasi', name: 'Sivakasi', state: 'Tamil Nadu', lat: 9.4533, lng: 77.8024, category: 'city', importance: 75, aliases: ['sivakashi', 'சிவகாசி'] },
  { id: 'gz-virudhunagar', name: 'Virudhunagar', state: 'Tamil Nadu', lat: 9.5680, lng: 77.9624, category: 'city', importance: 74, aliases: ['virudunagar', 'விருதுநகர்'] },
  { id: 'gz-krishnagiri', name: 'Krishnagiri', state: 'Tamil Nadu', lat: 12.5186, lng: 78.2137, category: 'city', importance: 77, aliases: ['krishnagri', 'கிருஷ்ணகிரி'] },
  { id: 'gz-dharmapuri', name: 'Dharmapuri', state: 'Tamil Nadu', lat: 12.1211, lng: 78.1582, category: 'city', importance: 76, aliases: ['dharmapuri', 'தர்மபுரி'] },
  { id: 'gz-namakkal', name: 'Namakkal', state: 'Tamil Nadu', lat: 11.2189, lng: 78.1674, category: 'city', importance: 76, aliases: ['namakal', 'நாமக்கல்'] },
  { id: 'gz-tiruvannamalai', name: 'Tiruvannamalai', state: 'Tamil Nadu', lat: 12.2253, lng: 79.0747, category: 'sights', importance: 83, aliases: ['thiruvannamalai', 'tvmalai', 'arunachalam', 'திருவண்ணாமலை'] },
  { id: 'gz-tiruvallur', name: 'Tiruvallur', state: 'Tamil Nadu', lat: 13.1439, lng: 79.9086, category: 'city', importance: 75, aliases: ['thiruvallur', 'tiruvalloor', 'திருவள்ளூர்'] },
  { id: 'gz-chengalpattu', name: 'Chengalpattu', state: 'Tamil Nadu', lat: 12.6819, lng: 79.9888, category: 'city', importance: 78, aliases: ['chengalpet', 'chengalpatt', 'செங்கல்பட்டு'] },
  { id: 'gz-tindivanam', name: 'Tindivanam', state: 'Tamil Nadu', lat: 12.2300, lng: 79.6550, category: 'city', importance: 72, aliases: ['thindivanam', 'திண்டிவனம்'] },
  { id: 'gz-mayiladuthurai', name: 'Mayiladuthurai', state: 'Tamil Nadu', lat: 11.1018, lng: 79.6520, category: 'city', importance: 74, aliases: ['mayavaram', 'மயிலாடுதுறை'] },
  { id: 'gz-ranipet', name: 'Ranipet', state: 'Tamil Nadu', lat: 12.9224, lng: 79.3326, category: 'city', importance: 72, aliases: ['ranipettai', 'ராணிப்பேட்டை'] },
  { id: 'gz-ambattur', name: 'Ambattur', state: 'Tamil Nadu', lat: 13.1143, lng: 80.1548, category: 'city', importance: 74, aliases: ['ambathur', 'ambatur', 'அம்பத்தூர்'] },
  { id: 'gz-avadi', name: 'Avadi', state: 'Tamil Nadu', lat: 13.1147, lng: 80.1098, category: 'city', importance: 74, aliases: ['avaadi', 'ஆவடி'] },
  { id: 'gz-theni', name: 'Theni', state: 'Tamil Nadu', lat: 10.0104, lng: 77.4768, category: 'city', importance: 74, aliases: ['teni', 'தேனி'] },
  { id: 'gz-ramanathapuram', name: 'Ramanathapuram', state: 'Tamil Nadu', lat: 9.3639, lng: 78.8395, category: 'city', importance: 74, aliases: ['ramnad', 'ramanad', 'ராமநாதபுரம்'] },
  { id: 'gz-pudukkottai', name: 'Pudukkottai', state: 'Tamil Nadu', lat: 10.3833, lng: 78.8001, category: 'city', importance: 73, aliases: ['pudukottai', 'புதுக்கோட்டை'] },
  { id: 'gz-karaikudi', name: 'Karaikudi', state: 'Tamil Nadu', lat: 10.0731, lng: 78.7802, category: 'city', importance: 75, aliases: ['karaikkudi', 'chettinad', 'காரைக்குடி'] },
  { id: 'gz-neyveli', name: 'Neyveli', state: 'Tamil Nadu', lat: 11.5450, lng: 79.4760, category: 'city', importance: 72, aliases: ['nlc', 'நெய்வேலி'] },
  { id: 'gz-sriperumbudur', name: 'Sriperumbudur', state: 'Tamil Nadu', lat: 12.9675, lng: 79.9419, category: 'city', importance: 74, aliases: ['sriperumbudhur', 'ஸ்ரீபெரும்புதூர்'] },
  { id: 'gz-mahabalipuram', name: 'Mahabalipuram', state: 'Tamil Nadu', lat: 12.6208, lng: 80.1945, category: 'sights', importance: 87, aliases: ['mamallapuram', 'mahabs', 'shore temple', 'மாமல்லபுரம்', 'மகாபலிபுரம்'] },
  { id: 'gz-tiruchendur', name: 'Tiruchendur', state: 'Tamil Nadu', lat: 8.4946, lng: 78.1219, category: 'sights', importance: 78, aliases: ['thiruchendur', 'திருச்செந்தூர்'] },
  { id: 'gz-palani', name: 'Palani', state: 'Tamil Nadu', lat: 10.4500, lng: 77.5161, category: 'sights', importance: 81, aliases: ['pazhani', 'palani temple', 'பழனி'] },
  { id: 'gz-srirangam', name: 'Srirangam', state: 'Tamil Nadu', lat: 10.8624, lng: 78.6932, category: 'sights', importance: 79, aliases: ['srirangam temple', 'ஸ்ரீரங்கம்'] },
  { id: 'gz-velankanni', name: 'Velankanni', state: 'Tamil Nadu', lat: 10.6819, lng: 79.8437, category: 'sights', importance: 79, aliases: ['vailankanni', 'velankani', 'வேளாங்கண்ணி'] },
  { id: 'gz-courtallam', name: 'Courtallam', state: 'Tamil Nadu', lat: 8.9344, lng: 77.2690, category: 'sights', importance: 77, aliases: ['kutralam', 'courtalam', 'குற்றாலம்'] },
  { id: 'gz-hogenakkal', name: 'Hogenakkal', state: 'Tamil Nadu', lat: 12.1182, lng: 77.7777, category: 'sights', importance: 77, aliases: ['hogenakkal falls', 'ஒகேனக்கல்'] },
  { id: 'gz-dhanushkodi', name: 'Dhanushkodi', state: 'Tamil Nadu', lat: 9.1773, lng: 79.4184, category: 'sights', importance: 76, aliases: ['dhanuskodi', 'தனுஷ்கோடி'] },
  { id: 'gz-meenakshi', name: 'Meenakshi Amman Temple', state: 'Tamil Nadu', lat: 9.9195, lng: 78.1193, category: 'sights', importance: 90, aliases: ['meenakshi temple', 'madurai meenakshi', 'meenatchi temple', 'மீனாட்சி கோவில்'] },

  // Hill Stations
  { id: 'gz-ooty', name: 'Ooty', state: 'Tamil Nadu', lat: 11.4102, lng: 76.6950, category: 'sights', importance: 93, aliases: ['udhagamandalam', 'ootacamund', 'oothy', 'ஊட்டி', 'உதகமண்டலம்'] },
  { id: 'gz-kodaikanal', name: 'Kodaikanal', state: 'Tamil Nadu', lat: 10.2381, lng: 77.4892, category: 'sights', importance: 91, aliases: ['kodai', 'kodaikannal', 'கொடைக்கானல்'] },
  { id: 'gz-yercaud', name: 'Yercaud', state: 'Tamil Nadu', lat: 11.7753, lng: 78.2093, category: 'sights', importance: 82, aliases: ['yercad', 'erkad', 'ஏற்காடு'] },
  { id: 'gz-valparai', name: 'Valparai', state: 'Tamil Nadu', lat: 10.3269, lng: 76.9554, category: 'sights', importance: 80, aliases: ['valparai hills', 'வால்பாறை'] },
  { id: 'gz-yelagiri', name: 'Yelagiri', state: 'Tamil Nadu', lat: 12.5787, lng: 78.6345, category: 'sights', importance: 79, aliases: ['elagiri', 'yelagiri hills', 'ஏலகிரி'] },
  { id: 'gz-coonoor', name: 'Coonoor', state: 'Tamil Nadu', lat: 11.3530, lng: 76.7959, category: 'sights', importance: 80, aliases: ['kunoor', 'conoor', 'குன்னூர்'] },
  { id: 'gz-kolli', name: 'Kolli Hills', state: 'Tamil Nadu', lat: 11.2485, lng: 78.3387, category: 'sights', importance: 78, aliases: ['kollimalai', 'kolli malai', 'கொல்லிமலை'] },
  { id: 'gz-munnar', name: 'Munnar', state: 'Kerala', lat: 10.0889, lng: 77.0595, category: 'sights', importance: 89, aliases: ['munar', 'மூணாறு'] },
  { id: 'gz-wayanad', name: 'Wayanad', state: 'Kerala', lat: 11.6854, lng: 76.1320, category: 'sights', importance: 86, aliases: ['wayanadu', 'வயநாடு'] },
  { id: 'gz-coorg', name: 'Coorg', state: 'Karnataka', lat: 12.3375, lng: 75.8069, category: 'sights', importance: 87, aliases: ['kodagu', 'madikeri'] },

  // Chennai Localities & Transit Hubs
  { id: 'gz-tambaram', name: 'Tambaram', state: 'Tamil Nadu', lat: 12.9249, lng: 80.1000, category: 'locality', importance: 86, aliases: ['tambarm', 'thambaram', 'east tambaram', 'west tambaram', 'தாம்பரம்'] },
  { id: 'gz-annanagar', name: 'Anna Nagar', state: 'Tamil Nadu', lat: 13.0850, lng: 80.2101, category: 'locality', importance: 84, aliases: ['ananagar', 'anna nagar chennai', 'அண்ணா நகர்'] },
  { id: 'gz-tnagar', name: 'T Nagar', state: 'Tamil Nadu', lat: 13.0418, lng: 80.2341, category: 'locality', importance: 87, aliases: ['thyagaraya nagar', 'tnagar', 't.nagar', 'pondibazar', 'pondy bazaar', 'தி நகர்'] },
  { id: 'gz-adyar', name: 'Adyar', state: 'Tamil Nadu', lat: 13.0012, lng: 80.2565, category: 'locality', importance: 83, aliases: ['adaiyar', 'அடையாறு'] },
  { id: 'gz-velachery', name: 'Velachery', state: 'Tamil Nadu', lat: 12.9815, lng: 80.2180, category: 'locality', importance: 84, aliases: ['velacherry', 'வேளச்சேரி'] },
  { id: 'gz-guindy', name: 'Guindy', state: 'Tamil Nadu', lat: 13.0067, lng: 80.2206, category: 'locality', importance: 85, aliases: ['gindy', 'கிண்டி'] },
  { id: 'gz-porur', name: 'Porur', state: 'Tamil Nadu', lat: 13.0382, lng: 80.1565, category: 'locality', importance: 82, aliases: ['poroor', 'போரூர்'] },
  { id: 'gz-koyambedu', name: 'Koyambedu', state: 'Tamil Nadu', lat: 13.0694, lng: 80.1948, category: 'locality', importance: 86, aliases: ['cmbt', 'koyambedu bus stand', 'கோயம்பேடு'] },
  { id: 'gz-sholinganallur', name: 'Sholinganallur', state: 'Tamil Nadu', lat: 12.9010, lng: 80.2279, category: 'locality', importance: 82, aliases: ['omr', 'sholinganalur', 'சோழிங்கநல்லூர்'] },
  { id: 'gz-ecr', name: 'East Coast Road (ECR)', state: 'Tamil Nadu', lat: 12.8230, lng: 80.2448, category: 'locality', importance: 84, aliases: ['ecr', 'east coast road', 'kovalam', 'covelong'] },
  { id: 'gz-marina', name: 'Marina Beach', state: 'Tamil Nadu', lat: 13.0499, lng: 80.2824, category: 'sights', importance: 89, aliases: ['marina', 'chennai beach', 'மெரினா'] },
  { id: 'gz-egmore', name: 'Egmore', state: 'Tamil Nadu', lat: 13.0732, lng: 80.2609, category: 'locality', importance: 83, aliases: ['chennai egmore', 'egmore railway station', 'எழும்பூர்'] },
  { id: 'gz-central', name: 'Chennai Central', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2755, category: 'locality', importance: 88, aliases: ['mgr central', 'puratchi thalaivar central', 'central railway station'] },
  { id: 'gz-airport-maa', name: 'Chennai International Airport', state: 'Tamil Nadu', lat: 12.9941, lng: 80.1709, category: 'locality', importance: 89, aliases: ['chennai airport', 'meenambakkam', 'airport chennai', 'maa airport'] },
  { id: 'gz-chromepet', name: 'Chromepet', state: 'Tamil Nadu', lat: 12.9516, lng: 80.1462, category: 'locality', importance: 80, aliases: ['chrompet', 'குரோம்பேட்டை'] },
  { id: 'gz-mylapore', name: 'Mylapore', state: 'Tamil Nadu', lat: 13.0368, lng: 80.2676, category: 'locality', importance: 82, aliases: ['kapaleeshwarar temple', 'மயிலாப்பூர்'] },
  { id: 'gz-medavakkam', name: 'Medavakkam', state: 'Tamil Nadu', lat: 12.9171, lng: 80.1923, category: 'locality', importance: 76, aliases: ['medavakam', 'மேடவாக்கம்'] },
  { id: 'gz-pallavaram', name: 'Pallavaram', state: 'Tamil Nadu', lat: 12.9675, lng: 80.1491, category: 'locality', importance: 78, aliases: ['palavaram', 'பல்லாவரம்'] },
  { id: 'gz-besant', name: 'Besant Nagar', state: 'Tamil Nadu', lat: 13.0003, lng: 80.2667, category: 'sights', importance: 82, aliases: ['elliots beach', 'bessie', 'பெசன்ட் நகர்'] },
  { id: 'gz-vandalur', name: 'Vandalur', state: 'Tamil Nadu', lat: 12.8913, lng: 80.0810, category: 'sights', importance: 78, aliases: ['vandalur zoo', 'arignar anna zoo', 'வண்டலூர்'] },
  { id: 'gz-kilambakkam', name: 'Kilambakkam Bus Terminus', state: 'Tamil Nadu', lat: 12.8669, lng: 80.0680, category: 'locality', importance: 82, aliases: ['kcbt', 'kilambakkam', 'கிளாம்பாக்கம்'] },
  { id: 'gz-nungambakkam', name: 'Nungambakkam', state: 'Tamil Nadu', lat: 13.0569, lng: 80.2425, category: 'locality', importance: 80, aliases: ['nungambakam', 'நுங்கம்பாக்கம்'] },
  { id: 'gz-thiruvanmiyur', name: 'Thiruvanmiyur', state: 'Tamil Nadu', lat: 12.9830, lng: 80.2594, category: 'locality', importance: 80, aliases: ['tiruvanmiyur', 'திருவான்மியூர்'] },

  // Major Indian Cities
  { id: 'gz-bengaluru', name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, category: 'city', importance: 98, aliases: ['bangalore', 'banglore', 'blr', 'பெங்களூர்'] },
  { id: 'gz-hyderabad', name: 'Hyderabad', state: 'Telangana', lat: 17.3850, lng: 78.4867, category: 'city', importance: 96, aliases: ['hyd', 'hyderabd', 'ஹைதராபாத்'] },
  { id: 'gz-kochi', name: 'Kochi', state: 'Kerala', lat: 9.9312, lng: 76.2673, category: 'city', importance: 90, aliases: ['cochin', 'ernakulam', 'கொச்சி'] },
  { id: 'gz-tvm', name: 'Thiruvananthapuram', state: 'Kerala', lat: 8.5241, lng: 76.9366, category: 'city', importance: 88, aliases: ['trivandrum', 'tvm', 'திருவனந்தபுரம்'] },
  { id: 'gz-mysuru', name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lng: 76.6394, category: 'city', importance: 87, aliases: ['mysore', 'mysor', 'மைசூர்'] },
  { id: 'gz-mumbai', name: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lng: 72.8777, category: 'city', importance: 99, aliases: ['bombay', 'bom', 'மும்பை'] },
  { id: 'gz-delhi', name: 'New Delhi', state: 'Delhi', lat: 28.6139, lng: 77.2090, category: 'city', importance: 99, aliases: ['delhi', 'dilli', 'டெல்லி'] },
  { id: 'gz-kolkata', name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, category: 'city', importance: 96, aliases: ['calcutta', 'கொல்கத்தா'] },
  { id: 'gz-pune', name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, category: 'city', importance: 92, aliases: ['poona', 'புனே'] },
  { id: 'gz-goa', name: 'Goa', state: 'Goa', lat: 15.4909, lng: 73.8278, category: 'sights', importance: 93, aliases: ['panaji', 'panjim', 'north goa', 'south goa', 'கோவா'] },
  { id: 'gz-tirupati', name: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192, category: 'sights', importance: 90, aliases: ['tirumala', 'tirupathi', 'திருப்பதி'] },
  { id: 'gz-vijayawada', name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.6480, category: 'city', importance: 86, aliases: ['bezawada', 'விஜயவாடா'] },
  { id: 'gz-vizag', name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185, category: 'city', importance: 87, aliases: ['vizag', 'vishakhapatnam', 'விசாகப்பட்டினம்'] },
  { id: 'gz-ahmedabad', name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, category: 'city', importance: 90, aliases: ['amdavad'] },
  { id: 'gz-jaipur', name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, category: 'city', importance: 90, aliases: ['pink city'] },
  { id: 'gz-kozhikode', name: 'Kozhikode', state: 'Kerala', lat: 11.2588, lng: 75.7804, category: 'city', importance: 83, aliases: ['calicut'] },
  { id: 'gz-thrissur', name: 'Thrissur', state: 'Kerala', lat: 10.5276, lng: 76.2144, category: 'city', importance: 82, aliases: ['trichur'] },
  { id: 'gz-mangaluru', name: 'Mangaluru', state: 'Karnataka', lat: 12.9141, lng: 74.8560, category: 'city', importance: 83, aliases: ['mangalore'] }
].map((item) => ({
  ...item,
  display_name: `${item.name}, ${item.state}, India`,
  searchTerms: [item.name, ...(item.aliases || [])]
}));

// ---------------------------------------------------------------------------
// 4. Levenshtein Distance & Fuzzy Similarity
// ---------------------------------------------------------------------------
function levenshteinDistance(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1 === s2) return 0;
  if (!s1.length) return s2.length;
  if (!s2.length) return s1.length;

  // Bounded 2-row DP (O(min) memory)
  const prev = new Array(s2.length + 1);
  const curr = new Array(s2.length + 1);
  for (let j = 0; j <= s2.length; j++) prev[j] = j;

  for (let i = 1; i <= s1.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= s2.length; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= s2.length; j++) prev[j] = curr[j];
  }
  return prev[s2.length];
}

function fuzzySimilarity(a, b) {
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (nb.startsWith(na)) return Math.min(0.96, 0.78 + (na.length / nb.length) * 0.18);
  if (nb.includes(na) && na.length >= 3) return Math.min(0.88, 0.65 + (na.length / nb.length) * 0.2);

  const dist = levenshteinDistance(na, nb);
  const maxLen = Math.max(na.length, nb.length);
  const editSim = Math.max(0, 1 - dist / maxLen);

  const pa = phoneticKey(na);
  const pb = phoneticKey(nb);
  if (pa && pb && pa === pb) return Math.max(editSim, 0.93);
  if (pa && pb && pb.startsWith(pa) && pa.length >= 3) return Math.max(editSim, 0.85);
  return editSim;
}

// ---------------------------------------------------------------------------
// 5. Elasticsearch-style Lightweight Trigram Inverted Index (In-Memory)
// ---------------------------------------------------------------------------
function extractTrigrams(str) {
  const padded = `  ${normalizeToken(str)} `;
  const set = new Set();
  for (let i = 0; i <= padded.length - 3; i++) {
    const tri = padded.slice(i, i + 3);
    if (tri.trim().length > 0) set.add(tri);
  }
  return Array.from(set);
}

function buildTrigramIndex(entries) {
  const index = new Map();
  entries.forEach((entry, idx) => {
    const allTris = new Set();
    entry.searchTerms.forEach((term) => {
      extractTrigrams(term).forEach((tri) => allTris.add(tri));
    });
    allTris.forEach((tri) => {
      if (!index.has(tri)) index.set(tri, []);
      index.get(tri).push(idx);
    });
  });
  return index;
}

const TRIGRAM_INDEX = buildTrigramIndex(GAZETTEER);

function searchLocalGazetteer(rawQuery, near) {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { matches: [], bestCanonicalCorrection: null };

  const qLower = trimmed.toLowerCase();
  const qNorm = normalizeToken(transliterateTamilToLatin(trimmed));
  const qPhonetic = phoneticKey(qNorm);

  // Step A: Direct Tamil Unicode / exact alias match check
  const candidateHitCounts = new Map();
  GAZETTEER.forEach((entry, idx) => {
    if (entry.searchTerms.some((t) => t.toLowerCase() === qLower || t.toLowerCase().includes(qLower))) {
      candidateHitCounts.set(idx, (candidateHitCounts.get(idx) || 0) + 10);
    }
  });

  // Step B: Trigram inverted index candidate recall
  const queryTris = extractTrigrams(qNorm);
  queryTris.forEach((tri) => {
    const postings = TRIGRAM_INDEX.get(tri);
    if (postings) {
      postings.forEach((idx) => {
        candidateHitCounts.set(idx, (candidateHitCounts.get(idx) || 0) + 1);
      });
    }
  });

  // If trigram recall is tiny (short query or heavy typo), scan entire compact gazetteer (~100 entries)
  const indicesToScore =
    candidateHitCounts.size < 8
      ? GAZETTEER.map((_, idx) => idx)
      : Array.from(candidateHitCounts.keys());

  const scored = [];
  let bestCanonical = null;

  for (const idx of indicesToScore) {
    const entry = GAZETTEER[idx];
    let bestSim = 0;
    let bestEdit = 99;
    let matchedTerm = entry.name;
    let isExactAlias = false;

    for (const term of entry.searchTerms) {
      const termLower = term.toLowerCase();
      if (termLower === qLower) {
        bestSim = 1;
        bestEdit = 0;
        matchedTerm = term;
        isExactAlias = true;
        break;
      }
      const tNorm = normalizeToken(term);
      if (!tNorm) continue;
      const sim = fuzzySimilarity(qNorm, tNorm);
      const edit = levenshteinDistance(qNorm, tNorm);
      const phMatch = qPhonetic && qPhonetic === phoneticKey(tNorm);

      const effectiveSim = phMatch ? Math.max(sim, 0.94) : sim;
      if (effectiveSim > bestSim || (effectiveSim === bestSim && edit < bestEdit)) {
        bestSim = effectiveSim;
        bestEdit = edit;
        matchedTerm = term;
      }
    }

    if (!isExactAlias && bestSim < 0.6 && bestEdit > 2) continue;
    // Guard short 2-3 char accidental fuzzy hits
    if (qNorm.length <= 3 && !isExactAlias && bestSim < 0.78 && !entry.searchTerms.some((t) => normalizeToken(t).startsWith(qNorm))) {
      continue;
    }

    let distanceKm;
    let spatialBonus = 0;
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      distanceKm = Math.round(getDistanceKm(near.lat, near.lng, entry.lat, entry.lng) * 10) / 10;
      if (distanceKm <= 5) spatialBonus = 45;
      else if (distanceKm <= 25) spatialBonus = 35;
      else if (distanceKm <= 100) spatialBonus = 22;
      else if (distanceKm <= 300) spatialBonus = 12;
      else if (distanceKm > 2500) spatialBonus = -25;
    }

    const totalScore =
      (isExactAlias ? 105 : Math.round(bestSim * 85)) +
      (matchedTerm.toLowerCase() === entry.name.toLowerCase() && bestSim > 0.9 ? 15 : 0) +
      Math.round((entry.importance || 60) * 0.3) +
      spatialBonus;

    scored.push({
      lat: String(entry.lat),
      lon: String(entry.lng),
      display_name: entry.display_name,
      category: entry.category,
      distanceKm,
      score: totalScore,
      similarity: bestSim,
      editDistance: bestEdit,
      matchedBy: isExactAlias ? 'alias' : bestEdit <= 2 && bestSim < 1 ? 'fuzzy' : 'gazetteer'
    });

    if (!bestCanonical || bestSim > bestCanonical.sim || (bestSim === bestCanonical.sim && entry.importance > bestCanonical.importance)) {
      if (bestSim >= 0.72 || bestEdit <= 2) {
        bestCanonical = { name: entry.name, sim: bestSim, importance: entry.importance };
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    matches: scored.slice(0, 6),
    bestCanonicalCorrection: bestCanonical ? bestCanonical.name : null
  };
}

// ---------------------------------------------------------------------------
// 6. NLP Natural Language Query Parser
// ---------------------------------------------------------------------------
const CATEGORY_KEYWORDS = [
  { category: 'fuel', regex: /\b(petrol\s*bunk|petrol\s*pump|petrol|diesel|fuel|gas\s*station|ev\s*charg\w*|charging\s*station)\b/i },
  { category: 'hospital', regex: /\b(hospital|clinic|pharmacy|medical|doctor|emergency|health\s*center)\b/i },
  { category: 'food', regex: /\b(restaurant|cafe|coffee|tea\s*shop|tea|biryani|tiffin|food|mess|bakery|eat|dinner|lunch|breakfast|hotel)\b/i },
  { category: 'stay', regex: /\b(resort|lodge|room|rooms|stay|hostel|guest\s*house|motel|villa)\b/i },
  { category: 'atm', regex: /\b(atm|bank|cash)\b/i },
  { category: 'sights', regex: /\b(temple|beach|park|waterfalls?|falls|fort|museum|monument|mall|viewpoint|tourist|sightseeing)\b/i }
];

function parseNaturalLocationQuery(raw) {
  const rawStr = String(raw || '').trim();
  const transliterated = transliterateTamilToLatin(rawStr);
  const cleaned = cleanTypos(transliterated);

  // Strip filler travel command prefixes
  let stripped = cleaned
    .replace(/^(navigate\s+to|route\s+to|directions\s+to|go\s+to|take\s+me\s+to|find\s+me|find|show\s+me|search\s+for|search|where\s+is)\s+/i, '')
    .replace(/\b(best|nearest|closest|good|top|open\s+now)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let category = null;
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.regex.test(stripped)) {
      category = rule.category;
      break;
    }
  }

  const isNearMe = /\b(near\s+me|nearby|around\s+me|close\s+to\s+me|here)\b/i.test(stripped);
  let locationText = '';

  const prepositionMatch = /\b(?:near|in|at|around|from|to)\s+(.+)$/i.exec(stripped);
  if (prepositionMatch && !/^me$/i.test(prepositionMatch[1].trim())) {
    locationText = prepositionMatch[1].trim();
  } else if (!isNearMe && category) {
    // Check if trailing words exist after removing category keyword (e.g. "madurai temple")
    let remainder = stripped;
    for (const rule of CATEGORY_KEYWORDS) {
      remainder = remainder.replace(rule.regex, ' ');
    }
    remainder = remainder.replace(/\s+/g, ' ').trim();
    if (remainder.length >= 2) {
      locationText = remainder;
    }
  } else if (!isNearMe) {
    locationText = stripped;
  }

  return {
    raw: rawStr,
    transliterated,
    cleaned: stripped || cleaned,
    category,
    isNearMe,
    locationText: locationText.replace(/\b(near\s+me|nearby|around\s+me)\b/gi, '').trim()
  };
}

// ---------------------------------------------------------------------------
// 7. Unified Ranking & Deduplication + Upstream Proxy with LRU Cache
// ---------------------------------------------------------------------------
function rankSearchCandidates(candidates, queryText, near, expectedCategory) {
  const qNorm = normalizeToken(transliterateTamilToLatin(cleanTypos(queryText)));
  const qPhonetic = phoneticKey(qNorm);
  const tokens = qNorm.split(' ').filter((t) => t.length >= 2);

  const scored = candidates.map((c) => {
    const label = String(c.display_name || '').toLowerCase();
    const primary = label.split(',')[0].trim();
    const primaryNorm = normalizeToken(primary);
    const labelNorm = normalizeToken(label);

    let score = Number.isFinite(c.score) ? c.score : 10;

    if (qNorm) {
      if (primaryNorm === qNorm) score += 100;
      else if (primaryNorm.startsWith(qNorm)) score += 70;
      else if (primaryNorm.includes(qNorm)) score += 45;

      const sim = fuzzySimilarity(qNorm, primaryNorm);
      score += Math.round(sim * 65);

      if (qPhonetic && primaryNorm && qPhonetic === phoneticKey(primaryNorm)) {
        score += 25;
      }

      if (tokens.length > 0) {
        let matchedCoverage = 0;
        const labelWords = labelNorm.split(' ');
        for (const qt of tokens) {
          if (labelNorm.includes(qt)) {
            matchedCoverage += 1;
          } else if (labelWords.some((lw) => fuzzySimilarity(qt, lw) >= 0.78)) {
            matchedCoverage += 0.85;
          }
        }
        score += Math.round((matchedCoverage / tokens.length) * 45);
      }
    }

    if (expectedCategory && c.category && c.category === expectedCategory) {
      score += 35;
    }

    let distanceKm = c.distanceKm;
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      const cLat = parseFloat(c.lat);
      const cLon = parseFloat(c.lon);
      if (Number.isFinite(cLat) && Number.isFinite(cLon)) {
        distanceKm = Math.round(getDistanceKm(near.lat, near.lng, cLat, cLon) * 10) / 10;
        if (distanceKm <= 5) score += 45;
        else if (distanceKm <= 25) score += 35;
        else if (distanceKm <= 100) score += 22;
        else if (distanceKm <= 300) score += 12;
        else if (distanceKm > 2500) score -= 25;
      }
    }

    return {
      lat: String(c.lat),
      lon: String(c.lon),
      display_name: String(c.display_name),
      category: c.category,
      distanceKm,
      matchedBy: c.matchedBy || 'geocode',
      score
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const deduped = [];
  for (const item of scored) {
    const latNum = parseFloat(item.lat);
    const lonNum = parseFloat(item.lon);
    const primaryName = normalizeToken(item.display_name.split(',')[0]);
    const isDup = deduped.some(
      (d) =>
        getDistanceKm(latNum, lonNum, parseFloat(d.lat), parseFloat(d.lon)) < 0.6 &&
        normalizeToken(d.display_name.split(',')[0]) === primaryName
    );
    if (!isDup) deduped.push(item);
    if (deduped.length >= 8) break;
  }

  return deduped;
}

const searchCache = new Map();
const MAX_CACHE_ENTRIES = 250;
const CACHE_TTL_MS = 5 * 60 * 1000;

function setCache(key, value) {
  if (searchCache.has(key)) searchCache.delete(key);
  searchCache.set(key, { ts: Date.now(), value });
  if (searchCache.size > MAX_CACHE_ENTRIES) {
    const oldest = searchCache.keys().next().value;
    searchCache.delete(oldest);
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchServerPhoton(q, near) {
  const params = new URLSearchParams({ q, limit: '6', lang: 'en' });
  if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
    params.set('lat', String(near.lat));
    params.set('lon', String(near.lng));
  }
  const data = await fetchJsonWithTimeout(`https://photon.komoot.io/api/?${params.toString()}`);
  const feats = Array.isArray(data?.features) ? data.features : [];
  return feats
    .map((feat) => {
      const coords = feat?.geometry?.coordinates;
      const props = feat?.properties;
      if (!Array.isArray(coords) || coords.length < 2 || !props) return null;
      const parts = [
        props.name,
        props.street,
        props.suburb || props.district,
        props.city || props.town || props.village || props.county,
        props.state,
        props.country
      ].filter(Boolean);
      const unique = Array.from(new Set(parts.map((p) => String(p).trim())));
      if (!unique.length) return null;
      const t = String(props.osm_value || props.type || '').toLowerCase();
      const boost =
        t === 'city' || t === 'town' || t === 'village' ? 30 : t === 'suburb' || t === 'station' ? 22 : 12;
      return {
        lat: String(coords[1]),
        lon: String(coords[0]),
        display_name: unique.join(', '),
        category: t || undefined,
        score: boost,
        matchedBy: 'photon'
      };
    })
    .filter(Boolean);
}

async function fetchServerNominatim(q, near) {
  const params = new URLSearchParams({
    format: 'json',
    q,
    limit: '6',
    'accept-language': 'en',
    addressdetails: '1'
  });
  if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
    const pad = 1.5;
    params.set('viewbox', `${near.lng - pad},${near.lat + pad},${near.lng + pad},${near.lat - pad}`);
    if (near.lat >= 6 && near.lat <= 37 && near.lng >= 68 && near.lng <= 98) {
      params.set('countrycodes', 'in');
    }
  }
  const data = await fetchJsonWithTimeout(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: { 'User-Agent': 'TripSyncApp/1.0 (https://tripsync-5z4z.onrender.com)' }
  });
  if (!Array.isArray(data)) return [];
  return data
    .filter((d) => d?.lat && d?.lon && d?.display_name)
    .map((d) => ({
      lat: String(d.lat),
      lon: String(d.lon),
      display_name: String(d.display_name),
      category: d.type || d.class || undefined,
      score: Math.round((Number(d.importance) || 0.3) * 30) + 15,
      matchedBy: 'nominatim'
    }));
}

function searchSqlitePlaces(db, query, near) {
  if (!db) return [];
  try {
    const rows =
      near && Number.isFinite(near.lat) && Number.isFinite(near.lng)
        ? db
            .prepare(
              'SELECT id, name, category, address, lat, lng, rating FROM places WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? LIMIT 40'
            )
            .all(near.lat - 2, near.lat + 2, near.lng - 2, near.lng + 2)
        : db.prepare('SELECT id, name, category, address, lat, lng, rating FROM places LIMIT 40').all();

    const qNorm = normalizeToken(query);
    return rows
      .filter((r) => {
        if (!qNorm) return false;
        const n = normalizeToken(`${r.name} ${r.address || ''}`);
        return n.includes(qNorm) || fuzzySimilarity(qNorm, normalizeToken(r.name)) >= 0.65;
      })
      .map((r) => ({
        lat: String(r.lat),
        lon: String(r.lng),
        display_name: r.address ? `${r.name}, ${r.address}` : r.name,
        category: r.category,
        score: Math.round((Number(r.rating) || 4) * 5) + 10,
        matchedBy: 'local_db'
      }));
  } catch {
    return [];
  }
}

async function runSmartSearch({ query, lat, lng, db, fetchOsmCategoryNearby }) {
  const rawQuery = String(query || '').trim();
  if (!rawQuery) {
    return { results: [], correctedQuery: '', parsedIntent: null };
  }

  const hasNear = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const near = hasNear ? { lat: Number(lat), lng: Number(lng) } : null;

  const cacheKey = `${rawQuery.toLowerCase()}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : 'none'}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.value;
  }

  const parsedIntent = parseNaturalLocationQuery(rawQuery);
  const gazQuery = parsedIntent.locationText || parsedIntent.cleaned || rawQuery;

  // Run local trigram + Levenshtein gazetteer search first (sub-millisecond)
  const gazRes = searchLocalGazetteer(gazQuery, near);
  const fullGazRes = gazQuery !== parsedIntent.raw ? searchLocalGazetteer(parsedIntent.raw, near) : { matches: [], bestCanonicalCorrection: null };
  const localMatches = [...gazRes.matches, ...fullGazRes.matches];

  const correctedQuery =
    gazRes.bestCanonicalCorrection ||
    fullGazRes.bestCanonicalCorrection ||
    parsedIntent.locationText ||
    parsedIntent.cleaned;

  const upstreamQuery =
    correctedQuery && normalizeToken(correctedQuery) !== normalizeToken(parsedIntent.cleaned)
      ? correctedQuery
      : parsedIntent.locationText || parsedIntent.cleaned;

  const sqliteMatches = searchSqlitePlaces(db, parsedIntent.cleaned, near);

  // Parallel upstream proxy calls (Nominatim with required User-Agent + Photon)
  const [photonRes, nominatimRes] =
    parsedIntent.isNearMe && parsedIntent.category && near
      ? [[], []]
      : await Promise.all([
          fetchServerPhoton(upstreamQuery, near),
          fetchServerNominatim(upstreamQuery, near)
        ]);

  let osmPoiMatches = [];
  if (parsedIntent.category && typeof fetchOsmCategoryNearby === 'function') {
    let anchor = null;
    if (parsedIntent.isNearMe && near) {
      anchor = near;
    } else if (gazRes.matches[0]) {
      anchor = { lat: parseFloat(gazRes.matches[0].lat), lng: parseFloat(gazRes.matches[0].lon) };
    } else if (photonRes[0]) {
      anchor = { lat: parseFloat(photonRes[0].lat), lng: parseFloat(photonRes[0].lon) };
    } else if (nominatimRes[0]) {
      anchor = { lat: parseFloat(nominatimRes[0].lat), lng: parseFloat(nominatimRes[0].lon) };
    }

    if (anchor) {
      try {
        const poiList = await fetchOsmCategoryNearby(anchor.lat, anchor.lng, parsedIntent.category, 4000);
        if (Array.isArray(poiList)) {
          osmPoiMatches = poiList.slice(0, 8).map((p) => ({
            lat: String(p.lat),
            lon: String(p.lng),
            display_name: p.address ? `${p.name}, ${p.address}` : p.name,
            category: p.category,
            distanceKm: p.distanceKm,
            score: 40,
            matchedBy: 'osm_nlp'
          }));
        }
      } catch {}
    }
  }

  const combinedPool = [...osmPoiMatches, ...localMatches, ...sqliteMatches, ...nominatimRes, ...photonRes];
  const rankTarget = parsedIntent.category && osmPoiMatches.length > 0 ? parsedIntent.cleaned : upstreamQuery;
  const results = rankSearchCandidates(combinedPool, rankTarget, near, parsedIntent.category);

  const output = {
    results,
    correctedQuery,
    parsedIntent
  };
  setCache(cacheKey, output);
  return output;
}

module.exports = {
  GAZETTEER,
  transliterateTamilToLatin,
  cleanTypos,
  phoneticKey,
  levenshteinDistance,
  fuzzySimilarity,
  parseNaturalLocationQuery,
  searchLocalGazetteer,
  rankSearchCandidates,
  runSmartSearch
};
