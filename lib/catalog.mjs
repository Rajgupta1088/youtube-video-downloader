export const tools = {
  "video-converter": [
    "Video converter",
    "Convert a clip to MP4 or WebM.",
    "mp4 webm",
  ],
  "video-to-mp3": ["Video to MP3", "Save the soundtrack as MP3.", "mp3"],
  "video-compressor": [
    "Video compressor",
    "Reduce bitrate with H.264 encoding.",
    "mp4",
  ],
  "video-cutter": [
    "Video cutter",
    "Keep a specific time range.",
    "mp4",
    "range",
  ],
  "video-to-gif": [
    "Video to GIF",
    "Loop up to ten seconds of video.",
    "gif",
    "start",
  ],
  "thumbnail-downloader": [
    "Frame extractor",
    "Save a video frame as an image.",
    "jpg png webp",
    "start",
  ],
  "video-merger": [
    "Video merger",
    "Join two clips with matching streams.",
    "mkv",
    "merge",
  ],
  "video-resizer": [
    "Video resizer",
    "Limit the width and keep proportions.",
    "mp4",
    "width",
  ],
  "video-rotator": [
    "Video rotator",
    "Rotate a clip clockwise by 90 degrees.",
    "mp4",
  ],
  "video-speed": [
    "Video speed",
    "Change playback speed and audio together.",
    "mp4",
    "speed",
  ],
  "video-metadata": ["Media inspector", "Read stream details as JSON.", "json"],
  "audio-converter": [
    "Audio converter",
    "Change the sound format or extract audio.",
    "mp3 m4a wav aac flac",
  ],
  "audio-cutter": [
    "Audio cutter",
    "Keep a section of a recording.",
    "mp3 wav",
    "range",
  ],
  "audio-merger": [
    "Audio merger",
    "Combine two tracks in order.",
    "mp3",
    "merge",
  ],
  "volume-booster": [
    "Volume booster",
    "Adjust the loudness multiplier.",
    "mp3 wav",
    "volume",
  ],
  "image-converter": [
    "Image converter",
    "Convert a still picture to a new format.",
    "jpg png webp",
  ],
  "image-compressor": [
    "Image compressor",
    "Re-encode a picture at reduced quality.",
    "webp jpg",
  ],
  "image-resizer": [
    "Image resizer",
    "Shrink a picture to fit a chosen width.",
    "webp jpg png",
    "width",
  ],
  "subtitle-tools": [
    "Subtitle editor",
    "Edit UTF-8 captions and convert SRT or VTT.",
    "srt vtt",
    "text",
  ],
  "subtitle-downloader": [
    "Subtitle extractor",
    "Export the first embedded text subtitle track.",
    "srt vtt",
  ],
};
export const aliases = {
  "video-to-mp4": "video-converter",
  "video-trimmer": "video-cutter",
  "audio-extractor": "audio-converter",
  "youtube-thumbnail-downloader": "thumbnail-downloader",
};
export const sites = {
  "YouTube Shorts": "youtube.com",
  YouTube: "youtube.com youtu.be",
  "Facebook Reels": "facebook.com",
  Facebook: "facebook.com fb.watch",
  "Instagram Reels": "instagram.com",
  "Instagram Posts": "instagram.com",
  Instagram: "instagram.com",
  TikTok: "tiktok.com",
  Snapchat: "snapchat.com",
  Twitter: "twitter.com x.com",
  Pinterest: "pinterest.com pin.it",
  Reddit: "reddit.com redd.it",
  Threads: "threads.net threads.com",
  LinkedIn: "linkedin.com",
  Tumblr: "tumblr.com",
  Bluesky: "bsky.app",
  Mastodon: "mastodon.social",
  ShareChat: "sharechat.com",
  Vimeo: "vimeo.com",
  Dailymotion: "dailymotion.com dai.ly",
  Twitch: "twitch.tv",
  Rumble: "rumble.com",
  Bilibili: "bilibili.com",
  Likee: "likee.video",
  SnackVideo: "snackvideo.com",
  Moj: "mojapp.in",
  Josh: "myjosh.in",
  Streamable: "streamable.com",
  "Internet Archive": "archive.org",
};
export const pages = Object.fromEntries(
  Object.keys(sites)
    .map((x) => [
      {
        "YouTube Shorts": "youtube-shorts",
        "Facebook Reels": "facebook-reels",
        "Instagram Reels": "instagram-reels",
        "Instagram Posts": "instagram-photo",
        Twitch: "twitch-clips",
      }[x] || x.toLowerCase().replaceAll(" ", "-") + "-video",
      x,
    ])
    .map(([slug, x]) => [slug + "-downloader", x]),
);
export const videoPages = {
  "youtube-video-downloader": "Paste a YouTube watch link, Short or youtu.be link to see available MP4 and MP3 formats.",
  "facebook-video-downloader": "Paste the full Facebook video or Reel URL. For a share link, open it first and copy the video address.",
  "instagram-video-downloader": "Paste a public Instagram Reel or single-video post. Silent clips are marked and have no MP3 option.",
};
export function detect(u) {
  const path = u.pathname.toLowerCase();
  return (
    Object.entries(sites).find(
      ([name, list]) =>
        list
          .split(" ")
          .some((h) => u.hostname === h || u.hostname.endsWith("." + h)) &&
        (!name.includes("Shorts") || path.startsWith("/shorts/")) &&
        (!name.includes("Reels") || /^\/reels?\//.test(path)) &&
        (!name.includes("Posts") || path.startsWith("/p/")),
    )?.[0] || "Direct"
  );
}
export const limit = 32 * 1024 * 1024;
