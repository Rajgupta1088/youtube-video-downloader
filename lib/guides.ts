import { tools } from "./catalog.mjs";
const names: Record<string, string> = {
  hi: "वीडियो कन्वर्टर|वीडियो से MP3|वीडियो का आकार घटाएँ|वीडियो काटें|वीडियो से GIF|वीडियो से फ़ोटो|वीडियो जोड़ें|वीडियो की चौड़ाई|वीडियो घुमाएँ|वीडियो की गति|मीडिया की जानकारी|ऑडियो कन्वर्टर|ऑडियो काटें|ऑडियो जोड़ें|आवाज़ बढ़ाएँ|इमेज कन्वर्टर|फ़ोटो का आकार घटाएँ|फ़ोटो की चौड़ाई|सबटाइटल संपादक|सबटाइटल निकालें",
  es: "Convertir vídeo|Vídeo a MP3|Comprimir vídeo|Recortar vídeo|Vídeo a GIF|Extraer fotograma|Unir vídeos|Ajustar tamaño|Girar vídeo|Velocidad de vídeo|Metadatos|Convertir audio|Cortar audio|Unir audios|Ajustar volumen|Convertir imagen|Comprimir imagen|Redimensionar imagen|Editar subtítulos|Extraer subtítulos",
  pt: "Converter vídeo|Vídeo para MP3|Comprimir vídeo|Cortar vídeo|Vídeo para GIF|Extrair quadro|Juntar vídeos|Redimensionar vídeo|Girar vídeo|Velocidade do vídeo|Metadados|Converter áudio|Cortar áudio|Juntar áudios|Ajustar volume|Converter imagem|Comprimir imagem|Redimensionar imagem|Editar legendas|Extrair legendas",
  fr: "Convertir une vidéo|Vidéo en MP3|Compresser une vidéo|Découper une vidéo|Vidéo en GIF|Extraire une image|Fusionner des vidéos|Redimensionner la vidéo|Tourner la vidéo|Vitesse de lecture|Métadonnées|Convertir l’audio|Couper l’audio|Fusionner des pistes|Régler le volume|Convertir une image|Compresser une image|Redimensionner l’image|Modifier les sous-titres|Extraire les sous-titres",
  de: "Video konvertieren|Video zu MP3|Video komprimieren|Video schneiden|Video zu GIF|Einzelbild speichern|Videos verbinden|Videogröße ändern|Video drehen|Wiedergabetempo|Metadaten|Audio konvertieren|Audio schneiden|Tonspuren verbinden|Lautstärke|Bild konvertieren|Bild komprimieren|Bildgröße ändern|Untertitel bearbeiten|Untertitel extrahieren",
  ar: "تحويل الفيديو|فيديو إلى MP3|ضغط الفيديو|قص الفيديو|فيديو إلى GIF|استخراج صورة|دمج الفيديو|تغيير حجم الفيديو|تدوير الفيديو|سرعة الفيديو|بيانات الوسائط|تحويل الصوت|قص الصوت|دمج الصوت|رفع الصوت|تحويل الصور|ضغط الصور|تغيير حجم الصور|تحرير الترجمة|استخراج الترجمة",
  id: "Konversi video|Video ke MP3|Kompres video|Potong video|Video ke GIF|Ambil bingkai|Gabung video|Ukuran video|Putar video|Kecepatan video|Metadata|Konversi audio|Potong audio|Gabung audio|Atur volume|Konversi gambar|Kompres gambar|Ukuran gambar|Edit takarir|Ekstrak takarir",
  bn: "ভিডিও রূপান্তর|ভিডিও থেকে MP3|ভিডিও সংকোচন|ভিডিও কাটুন|ভিডিও থেকে GIF|ফ্রেম নিন|ভিডিও জোড়া দিন|ভিডিওর আকার|ভিডিও ঘোরান|ভিডিওর গতি|মিডিয়া তথ্য|অডিও রূপান্তর|অডিও কাটুন|অডিও জোড়া দিন|ভলিউম বাড়ান|ছবি রূপান্তর|ছবি সংকোচন|ছবির আকার|সাবটাইটেল সম্পাদনা|সাবটাইটেল নিন",
  ur: "ویڈیو تبدیل کریں|ویڈیو سے MP3|ویڈیو کا حجم کم کریں|ویڈیو کاٹیں|ویڈیو سے GIF|تصویر نکالیں|ویڈیو جوڑیں|ویڈیو کا سائز|ویڈیو گھمائیں|ویڈیو کی رفتار|میڈیا کی معلومات|آڈیو تبدیل کریں|آڈیو کاٹیں|آڈیو جوڑیں|آواز بڑھائیں|تصویر تبدیل کریں|تصویر کا حجم کم کریں|تصویر کا سائز|سب ٹائٹل کی تدوین|سب ٹائٹل نکالیں",
  ja: "動画変換|動画からMP3へ|動画圧縮|動画カット|動画からGIFへ|フレーム抽出|動画結合|動画サイズ変更|動画回転|再生速度|メタデータ|音声変換|音声カット|音声結合|音量調整|画像変換|画像圧縮|画像サイズ変更|字幕編集|字幕抽出",
  vi: "Đổi định dạng video|Video sang MP3|Nén video|Cắt video|Video sang GIF|Trích khung hình|Ghép video|Đổi kích thước video|Xoay video|Tốc độ video|Siêu dữ liệu|Đổi định dạng âm thanh|Cắt âm thanh|Ghép âm thanh|Tăng âm lượng|Đổi định dạng ảnh|Nén ảnh|Đổi kích thước ảnh|Sửa phụ đề|Trích phụ đề",
};
export function label(lang: string, slug: string) {
  const index = Object.keys(tools).indexOf(slug);
  return (
    names[lang]?.split("|")[index] || tools[slug as keyof typeof tools]?.[0]
  );
}
export const guides: Record<string, string[]> = {
  "video-converter": [
    "Which format should I choose?",
    "MP4 combines H.264 video and AAC sound when an audio track exists. WebM uses VP9 and Opus. Try MP4 first for sharing with unfamiliar devices.",
  ],
  "video-to-mp3": [
    "Why does a silent video fail?",
    "An MP3 needs an audio stream. Use Media inspector to look for an audio codec. A clip without a soundtrack has nothing to extract.",
  ],
  "video-compressor": [
    "Why is my output sometimes larger?",
    "The encoder uses H.264 at a constant quality setting. A small file encoded with a newer codec can grow. Compare both sizes before replacing the original.",
  ],
  "video-cutter": [
    "How do I save just the middle?",
    "For a 15-second excerpt beginning one minute into the video, enter 60 for Start and 75 for End. Times are seconds from the start of the original.",
  ],
  "video-to-gif": [
    "How long will my loop be?",
    "Choose the first second. The tool takes up to ten seconds from there, samples twelve frames per second and caps the width at 480 pixels. GIF does not carry sound.",
  ],
  "thumbnail-downloader": [
    "Can I choose a precise frame?",
    "Enter a time such as 2.5 seconds. Choose PNG for text-heavy graphics or JPEG for a smaller photograph. This extracts a frame from your file, independent of any platform cover art.",
  ],
  "video-merger": [
    "Which clips can I join?",
    "Use two clips with the same resolution, codec layout and audio presence. Put the opening clip first. The combined result is an MKV file.",
  ],
  "video-resizer": [
    "Will my clip be stretched?",
    "The width is a ceiling. Height is calculated from the source proportions and rounded to an even value. Smaller videos keep their original width.",
  ],
  "video-rotator": [
    "Which way does the frame turn?",
    "Output is rotated a quarter turn clockwise. Preview before sharing, especially for phone recordings that already contain orientation metadata.",
  ],
  "video-speed": [
    "What happens to the audio?",
    "Choose a multiplier between 0.5 and 2. At twice the speed, a minute becomes roughly thirty seconds. The audio tempo follows the video.",
  ],
  "video-metadata": [
    "What is inside the JSON?",
    "Inspect the detected container, codecs, picture dimensions, audio presence and timing when provided. Missing information stays empty. Creator fields come from the file itself.",
  ],
  "audio-converter": [
    "Which audio format suits editing?",
    "WAV stores uncompressed samples and can reach the size limit quickly. MP3 is smaller. FLAC preserves the decoded sound but cannot restore discarded detail.",
  ],
  "audio-cutter": [
    "Can I cut fractional seconds?",
    "Use decimal timestamps. For a two-second sound starting halfway through the first second, enter 0.5 and 2.5. Choose WAV for further editing.",
  ],
  "audio-merger": [
    "Will both tracks play together?",
    "They play one after the other in selection order. Choose two recordings with audible tracks to export a continuous MP3.",
  ],
  "volume-booster": [
    "What gain should I use?",
    "Start with 1.2 for a gentle increase. Values under 1 reduce volume. High gain can clip peaks and distort the result.",
  ],
  "image-converter": [
    "Which format keeps transparency?",
    "Choose PNG or WebP for transparent areas. JPEG discards transparency. Input must be a still JPEG, PNG or WebP image.",
  ],
  "image-compressor": [
    "What happens to image detail?",
    "JPEG and WebP use a quality setting of 65. This can blur fine lettering. Compare a cropped section against the original before publishing.",
  ],
  "image-resizer": [
    "What width should I enter?",
    "Use the intended display width in pixels. The picture fits within that width without enlarging a smaller original.",
  ],
  "subtitle-tools": [
    "How do I convert SRT to WebVTT?",
    "Paste or upload UTF-8 captions under 500 KB. Keep each start and end time, edit the text, then choose VTT. Choose SRT for the reverse conversion.",
  ],
  "subtitle-downloader": [
    "Can I extract captions burned into a video?",
    "Only the first embedded text track can be exported. Captions drawn into video frames and bitmap subtitles require a separate transcription workflow.",
  ],
};
