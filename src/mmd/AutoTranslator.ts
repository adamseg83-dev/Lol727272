// Offline Auto-Translator for Foreign MMD Names (Japanese, Chinese, Korean -> English)

const EXACT_DICTIONARY: Record<string, string> = {
  // Core Skeleton & Bones
  '全ての親': 'Master Root',
  'すべての親': 'Master Root',
  'センター': 'Center',
  'ｾﾝﾀｰ': 'Center',
  'グルーブ': 'Groove',
  '腰': 'Waist',
  '下半身': 'Lower Body',
  '上半身': 'Upper Body',
  '上半身2': 'Upper Chest',
  '上半身3': 'Upper Chest 2',
  '首': 'Neck',
  '頭': 'Head',
  '头': 'Head',
  '头部': 'Head',
  '脖子': 'Neck',
  '颈部': 'Neck',
  '胸': 'Chest',
  '胸部': 'Chest',
  '左胸': 'Left Breast',
  '右胸': 'Right Breast',
  '左乳': 'Left Breast',
  '右乳': 'Right Breast',
  '左おっぱい': 'Left Breast',
  '右おっぱい': 'Right Breast',
  '左尻': 'Left Glute',
  '右尻': 'Right Glute',
  '左臀': 'Left Glute',
  '右臀': 'Right Glute',
  'お尻': 'Glutes',
  '臀部': 'Glutes',
  '屁股': 'Glutes',
  '両目': 'Both Eyes',
  '左目': 'Left Eye',
  '右目': 'Right Eye',
  '左肩': 'Left Shoulder',
  '右肩': 'Right Shoulder',
  '左腕': 'Left Arm',
  '右腕': 'Right Arm',
  '左腕捩': 'Left Arm Twist',
  '右腕捩': 'Right Arm Twist',
  '左ひじ': 'Left Elbow',
  '右ひじ': 'Right Elbow',
  '左肘': 'Left Elbow',
  '右肘': 'Right Elbow',
  '左手捩': 'Left Wrist Twist',
  '右手捩': 'Right Wrist Twist',
  '左手首': 'Left Wrist',
  '右手首': 'Right Wrist',
  '左手': 'Left Hand',
  '右手': 'Right Hand',
  '左ダミー': 'Left Dummy',
  '右ダミー': 'Right Dummy',
  '左足': 'Left Thigh',
  '右足': 'Right Thigh',
  '左足D': 'Left Thigh Deform',
  '右足D': 'Right Thigh Deform',
  '左ひざ': 'Left Knee',
  '右ひざ': 'Right Knee',
  '左膝': 'Left Knee',
  '右膝': 'Right Knee',
  '左ひざD': 'Left Knee Deform',
  '右ひざD': 'Right Knee Deform',
  '左足首': 'Left Ankle',
  '右足首': 'Right Ankle',
  '左足首D': 'Left Ankle Deform',
  '右足首D': 'Right Ankle Deform',
  '左足先EX': 'Left Toe Tip',
  '右足先EX': 'Right Toe Tip',
  '左つま先': 'Left Toe',
  '右つま先': 'Right Toe',
  '左足ＩＫ': 'Left Foot IK',
  '右足ＩＫ': 'Right Foot IK',
  '左足IK': 'Left Foot IK',
  '右足IK': 'Right Foot IK',
  '左つま先ＩＫ': 'Left Toe IK',
  '右つま先ＩＫ': 'Right Toe IK',
  '左つま先IK': 'Left Toe IK',
  '右つま先IK': 'Right Toe IK',
  'ネコミミ': 'Cat Ears',
  'うさみみ': 'Bunny Ears',
  'しっぽ': 'Tail',
  '尻尾': 'Tail',
  '尾巴': 'Tail',

  // Outfit / Material Parts (Japanese & Chinese)
  'スカート': 'Skirt',
  'ミニスカート': 'Mini Skirt',
  'プリーツスカート': 'Pleated Skirt',
  '裙子': 'Skirt',
  '短裙': 'Mini Skirt',
  '长裙': 'Long Skirt',
  '百褶裙': 'Pleated Skirt',
  '裙摆': 'Skirt Hem',
  'シャツ': 'Shirt',
  'Yシャツ': 'Dress Shirt',
  'Tシャツ': 'T-Shirt',
  '上衣': 'Shirt / Top',
  '衬衫': 'Shirt',
  '衬衣': 'Shirt',
  '体恤': 'T-Shirt',
  'T恤': 'T-Shirt',
  'ブラウス': 'Blouse',
  'トップス': 'Top',
  'ジャケット': 'Jacket',
  '外套': 'Jacket',
  'コート': 'Coat',
  'ベスト': 'Vest',
  'セーター': 'Sweater',
  '毛衣': 'Sweater',
  'パーカー': 'Hoodie',
  '卫衣': 'Hoodie',
  'ドレス': 'Dress',
  '连衣裙': 'Dress',
  'ワンピース': 'One-Piece Dress',
  '衣装': 'Outfit',
  '服装': 'Outfit',
  '衣服': 'Clothes',
  '制服': 'Uniform',
  '水着': 'Swimsuit',
  '泳衣': 'Swimsuit',
  'ビキニ': 'Bikini',
  '下着': 'Underwear',
  '内衣': 'Underwear',
  'ブラ': 'Bra',
  '胸罩': 'Bra',
  'パンツ': 'Shorts / Briefs',
  'ショーツ': 'Briefs',
  '短裤': 'Shorts',
  '内裤': 'Briefs',
  'ズボン': 'Pants',
  '长裤': 'Pants',
  'ベルト': 'Belt',
  '腰带': 'Belt',
  'リボン': 'Ribbon',
  '蝴蝶结': 'Ribbon',
  'ネクタイ': 'Necktie',
  '领带': 'Necktie',
  '襟': 'Collar',
  '领子': 'Collar',
  '袖': 'Sleeve',
  '袖子': 'Sleeves',
  '靴下': 'Socks',
  '袜子': 'Socks',
  'ソックス': 'Socks',
  'ニーソ': 'Knee Socks',
  'ニーソックス': 'Knee Socks',
  'ストッキング': 'Stockings',
  'タイツ': 'Tights',
  '丝袜': 'Stockings',
  '黑丝': 'Black Stockings',
  '白丝': 'White Stockings',
  '靴': 'Shoes',
  'シューズ': 'Shoes',
  'ブーツ': 'Boots',
  'ヒール': 'Heels',
  'パンプス': 'Pumps',
  'ローファー': 'Loafers',
  '鞋子': 'Shoes',
  '鞋': 'Shoes',
  '靴子': 'Boots',
  '高跟鞋': 'High Heels',
  '手袋': 'Gloves',
  'グローブ': 'Gloves',
  '手套': 'Gloves',
  '帽子': 'Hat',
  'ハット': 'Hat',
  'キャップ': 'Cap',
  'カチューシャ': 'Headband',
  '发箍': 'Headband',
  'チョーカー': 'Choker',
  '项圈': 'Choker',
  'ネックレス': 'Necklace',
  '项链': 'Necklace',
  '眼鏡': 'Glasses',
  'メガネ': 'Glasses',
  '眼镜': 'Glasses',
  '翼': 'Wings',
  '羽': 'Feathers / Wings',
  '翅膀': 'Wings',
  'アクセサリー': 'Accessory',
  '饰品': 'Accessory',
  '装饰': 'Accessory',
  '装飾': 'Accessory',

  // Body / Skin / Hair / Face Materials
  '肌': 'Body Skin',
  '皮膚': 'Body Skin',
  '皮肤': 'Body Skin',
  '素体': 'Base Body',
  '体': 'Body',
  '身体': 'Body',
  'ボディ': 'Body',
  '顔': 'Face',
  '脸': 'Face',
  '脸部': 'Face',
  'フェイス': 'Face',
  '髪': 'Hair',
  '髪の毛': 'Hair',
  '头发': 'Hair',
  '前髪': 'Front Bangs',
  '刘海': 'Front Bangs',
  '後髪': 'Back Hair',
  '后发': 'Back Hair',
  '横髪': 'Side Hair',
  '側髪': 'Side Hair',
  'ツインテール': 'Twin Tails',
  '双马尾': 'Twin Tails',
  'ポニーテール': 'Ponytail',
  '马尾': 'Ponytail',
  'アホ毛': 'Hair Strand',
  '呆毛': 'Hair Strand',
  '目': 'Eyes',
  '瞳': 'Iris',
  '白目': 'Eye Whites',
  '眼白': 'Eye Whites',
  '眼球': 'Eyeball',
  'ハイライト': 'Eye Highlight',
  '高光': 'Eye Highlight',
  'まつ毛': 'Eyelashes',
  '睫毛': 'Eyelashes',
  '二重': 'Eyelid',
  '眉毛': 'Eyebrows',
  '眉': 'Eyebrows',
  '口': 'Mouth',
  '嘴': 'Mouth',
  '口内': 'Inner Mouth',
  '歯': 'Teeth',
  '牙齿': 'Teeth',
  '舌': 'Tongue',
  '舌头': 'Tongue',
  '頬': 'Cheeks',
  '赤面': 'Blush',
  '腮红': 'Blush',
  '爪': 'Nails',
  '指甲': 'Nails',

  // Facial Morphs (Japanese & Chinese)
  'まばたき': 'Blink',
  '眨眼': 'Blink',
  '笑い': 'Happy Eyes',
  '笑': 'Smile',
  '微笑': 'Smile',
  'ウィンク': 'Wink Left',
  'ウィンク右': 'Wink Right',
  'ウィンク２': 'Soft Wink Left',
  'ウィンク２右': 'Soft Wink Right',
  'なごみ': 'Gentle Eyes',
  'はぅ': 'Shy Eyes',
  'びっくり': 'Surprised',
  '惊讶': 'Surprised',
  'じと目': 'Half-Lidded',
  '閉じ目': 'Closed Eyes',
  '闭眼': 'Closed Eyes',
  'あ': 'Mouth A',
  'い': 'Mouth I',
  'う': 'Mouth U',
  'え': 'Mouth E',
  'お': 'Mouth O',
  'ワ': 'Open Smile',
  'ん': 'Mouth M',
  'にこり': 'Gentle Smile',
  'にやり': 'Smirk',
  '口角上げ': 'Mouth Corners Up',
  '口角下げ': 'Mouth Corners Down',
  '怒り': 'Angry',
  '生气': 'Angry',
  '悲しい': 'Sad',
  '悲伤': 'Sad',
  '困る': 'Worried',
  '真面目': 'Serious',
  '上': 'Up',
  '下': 'Down',
  '前': 'Forward',
  '後': 'Back',
  '照れ': 'Blush',
  '害羞': 'Blush',
  '青ざめ': 'Pale Face',
  '涙': 'Tears',
  '眼泪': 'Tears',
  '瞳小': 'Small Pupils',
  'カメラ目線': 'Look at Camera',
  'ぺろっ': 'Tongue Out',
};

const PHRASE_REPLACEMENTS: [RegExp, string][] = [
  [/スカート|裙子|短裙|百褶裙|长裙|裙/gi, 'Skirt'],
  [/シャツ|ブラウス|トップス|上衣|衬衫|衬衣|T恤/gi, 'Shirt'],
  [/ジャケット|コート|外套/gi, 'Jacket'],
  [/パーカー|卫衣/gi, 'Hoodie'],
  [/ドレス|ワンピース|连衣裙/gi, 'Dress'],
  [/水着|泳衣|ビキニ/gi, 'Swimsuit'],
  [/下着|内衣|ブラ|胸罩/gi, 'Underwear'],
  [/パンツ|ショーツ|短裤|内裤/gi, 'Shorts'],
  [/ストッキング|タイツ|ニーソ|靴下|ソックス|丝袜|袜子/gi, 'Stockings'],
  [/ブーツ|シューズ|ヒール|パンプス|靴子|高跟鞋|鞋子|靴/gi, 'Shoes'],
  [/リボン|蝴蝶结/gi, 'Ribbon'],
  [/ネクタイ|领带/gi, 'Tie'],
  [/チョーカー|项圈/gi, 'Choker'],
  [/ネックレス|项链/gi, 'Necklace'],
  [/メガネ|眼鏡|眼镜/gi, 'Glasses'],
  [/帽子|ハット|キャップ/gi, 'Hat'],
  [/ツインテ|双马尾/gi, 'Twin Tails'],
  [/ポニテ|马尾/gi, 'Ponytail'],
  [/前髪|刘海/gi, 'Bangs'],
  [/後髪|后发/gi, 'Back Hair'],
  [/髪|头发|发/gi, 'Hair'],
  [/皮膚|皮肤|肌/gi, 'Skin'],
  [/素体|身体|ボディ|体/gi, 'Body'],
  [/顔|脸部|脸/gi, 'Face'],
  [/ハイライト|高光/gi, 'Highlight'],
  [/まつ毛|睫毛/gi, 'Eyelashes'],
  [/白目|眼白/gi, 'Sclera'],
  [/瞳|目|眼睛|眼/gi, 'Eye'],
  [/眉|眉毛/gi, 'Brow'],
  [/口|嘴/gi, 'Mouth'],
  [/歯|牙/gi, 'Teeth'],
  [/舌/gi, 'Tongue'],
  [/頬|腮红|赤面|照れ/gi, 'Blush'],
  [/全ての親|すべての親/gi, 'Master Root'],
  [/センター/gi, 'Center'],
  [/グルーブ/gi, 'Groove'],
  [/下半身/gi, 'Lower Body'],
  [/上半身/gi, 'Upper Body'],
  [/頭|头/gi, 'Head'],
  [/首|颈/gi, 'Neck'],
  [/腰/gi, 'Waist'],
  [/胸|乳|おっぱい/gi, 'Breast'],
  [/尻|臀|屁股/gi, 'Glute'],
  [/肩/gi, 'Shoulder'],
  [/腕捩/gi, 'Arm Twist'],
  [/手捩/gi, 'Wrist Twist'],
  [/腕|手臂/gi, 'Arm'],
  [/ひじ|肘/gi, 'Elbow'],
  [/手首|手腕/gi, 'Wrist'],
  [/手袋|手套/gi, 'Gloves'],
  [/親指/gi, 'Thumb'],
  [/人指|人差し指/gi, 'Index Finger'],
  [/中指/gi, 'Middle Finger'],
  [/薬指/gi, 'Ring Finger'],
  [/小指/gi, 'Pinky'],
  [/手/gi, 'Hand'],
  [/ひざ|膝/gi, 'Knee'],
  [/足首|脚踝/gi, 'Ankle'],
  [/つま先|足先|脚趾/gi, 'Toe'],
  [/足|脚/gi, 'Leg'],
  [/ベルト|腰带/gi, 'Belt'],
  [/襟|领/gi, 'Collar'],
  [/袖/gi, 'Sleeve'],
  [/翼|羽|翅膀/gi, 'Wings'],
  [/尻尾|しっぽ|尾巴/gi, 'Tail'],
  [/耳/gi, 'Ear'],
  [/飾|装饰|装飾/gi, 'Trim'],
  [/ボタン|纽扣/gi, 'Button'],
  [/フリル|蕾丝|レース/gi, 'Lace'],
  [/金属|メタル/gi, 'Metal'],
  [/影|阴影/gi, 'Shadow'],
  [/光/gi, 'Glow'],
  [/黒|黑/gi, 'Black'],
  [/白/gi, 'White'],
  [/赤|红/gi, 'Red'],
  [/青|蓝/gi, 'Blue'],
  [/緑|绿/gi, 'Green'],
  [/金/gi, 'Gold'],
  [/銀|银/gi, 'Silver'],
  [/ピンク|桃|粉/gi, 'Pink'],
  [/紫/gi, 'Purple'],
  [/左/gi, 'Left'],
  [/右/gi, 'Right'],
  [/前/gi, 'Front'],
  [/後|后/gi, 'Back'],
  [/上/gi, 'Upper'],
  [/下/gi, 'Lower'],
  [/内|裏|里/gi, 'Inner'],
  [/外/gi, 'Outer'],
  [/ＩＫ/g, 'IK'],
];

const KANA_MAP: Record<string, string> = {
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヲ: 'wo', ン: 'n',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o',
  ャ: 'ya', ュ: 'yu', ョ: 'yo', ー: '', ッ: '',
};

function kanaToRomaji(input: string): string {
  // Normalize hiragana to katakana first
  const kata = input.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60)
  );
  let out = '';
  for (let i = 0; i < kata.length; i++) {
    const c = kata[i];
    if (KANA_MAP[c] !== undefined) {
      out += KANA_MAP[c];
    } else {
      out += c;
    }
  }
  return out;
}

const HAS_NON_ASCII = /[^\x20-\x7E]/;

export function translateMMDName(
  raw: string,
  fallbackPrefix = 'Part',
  indexNumber?: number
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return indexNumber !== undefined ? `${fallbackPrefix} ${indexNumber}` : fallbackPrefix;
  }

  // Exact match
  const exact = EXACT_DICTIONARY[trimmed];
  if (exact) return exact;

  // Already clean English
  if (!HAS_NON_ASCII.test(trimmed)) {
    return trimmed
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  let result = trimmed.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    result = result.replace(pattern, ` ${replacement} `);
  }

  // Convert any remaining Japanese Kana to readable Romaji
  result = kanaToRomaji(result);

  // Strip any remaining untranslated CJK/Hangul symbols cleanly while keeping known ASCII words
  const cleanedAscii = result
    .replace(/[^\x20-\x7E]+/g, ' ')
    .replace(/[_.,:;!?()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedAscii.length >= 2) {
    // Title-case words nicely
    return cleanedAscii
      .split(' ')
      .filter(Boolean)
      .map((w) => (w.length <= 2 && /^[A-Z0-9]+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  }

  return indexNumber !== undefined ? `${fallbackPrefix} ${indexNumber}` : fallbackPrefix;
}

export function classifyPartCategory(
  rawName: string,
  englishName: string
): 'clothing' | 'hair' | 'accessory' | 'body' | 'face' {
  const combined = `${rawName} ${englishName}`.toLowerCase();
  if (/hair|bangs|ponytail|twin tail|髪|头发|刘海|马尾|머리/.test(combined)) return 'hair';
  if (/face|eye|iris|brow|mouth|teeth|tongue|lash|blush|sclera|顔|脸|目|瞳|眉|口|歯|舌|睫毛/.test(combined)) {
    return 'face';
  }
  if (/skin|body|肌|皮膚|皮肤|素体|身体|ボディ/.test(combined)) return 'body';
  if (/ribbon|tie|choker|necklace|glasses|hat|wing|tail|accessory|trim|ear|蝴蝶结|领带|项圈|眼镜|帽子|饰品|装饰|リボン|眼鏡/.test(combined)) {
    return 'accessory';
  }
  return 'clothing';
}

export function isSkirtPartName(rawName: string, englishName: string): boolean {
  return /skirt|スカート|裙/i.test(`${rawName} ${englishName}`);
}

export function isShirtPartName(rawName: string, englishName: string): boolean {
  return /shirt|top|blouse|jacket|coat|hoodie|sweater|vest|collar|シャツ|上衣|衬衫|衬衣|ブラウス|トップス|ジャケット|襟/i.test(
    `${rawName} ${englishName}`
  );
}
