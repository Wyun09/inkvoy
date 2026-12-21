// Redesigned unified SVG icon system for Inkvoy (1.5px stroke, rounded caps, zero emojis).
const PATHS = {
  brand: '<path d="M4 15.5c2.2-1.8 4.4-1.8 6.6 0s4.4 1.8 6.6 0L20 13.8"/><path d="M4 11c2.2-1.8 4.4-1.8 6.6 0s4.4 1.8 6.6 0L20 9.3"/><circle cx="12" cy="6.2" r="2"/>',
  menu: '<path d="M4 7h16M4 12h12M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none"/>',
  sliders: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  chat: '<path d="M5 7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5v6A2.5 2.5 0 0 1 16.5 16H11l-4 3v-3H7.5A2.5 2.5 0 0 1 5 13.5z"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7A2 2 0 0 1 20.5 9.5v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  folderPlus: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7A2 2 0 0 1 20.5 9.5v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11v4M10 13h4"/>',
  file: '<path d="M6.5 4h7.5L18 8v12H6.5z"/><path d="M14 4v4h4"/>',
  fileCode: '<path d="M6.5 4h7.5L18 8v12H6.5z"/><path d="M14 4v4h4"/><path d="m10 13-1.8 1.8L10 16.6M14 13l1.8 1.8L14 16.6"/>',
  fileImage: '<path d="M6.5 4h7.5L18 8v12H6.5z"/><path d="M14 4v4h4"/><circle cx="10" cy="12" r="1.2"/><path d="m7.5 17.5 3-3 2.5 2.5 2-2 2.5 2.5"/>',
  terminal: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m7.5 10 2.8 2-2.8 2M12.5 14h4"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.8 12h16.4M12 3.5c2.6 2.5 2.6 14.5 0 17M12 3.5c-2.6 2.5-2.6 14.5 0 17"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.6 15.6 4.4 4.4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7.3l2.1-2.1a4 4 0 0 0-5.7-5.7L10.8 7.8"/><path d="M14 10a4 4 0 0 0-5.7-.3L6.2 11.8a4 4 0 0 0 5.7 5.7l1.3-1.3"/>',
  external: '<path d="M14 5h5v5M19 5l-8.5 8.5"/><path d="M17 13v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18.5v-9A1.5 1.5 0 0 1 6.5 8H11"/>',
  copy: '<rect x="9" y="9" width="10.5" height="10.5" rx="2"/><path d="M5.5 15V6.5A1.5 1.5 0 0 1 7 5h8.5"/>',
  check: '<path d="m5.5 12.5 4.2 4.2 8.8-9"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  spark: '<path d="M12 2.5 14.3 9.7 21.5 12l-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3Z" fill="currentColor" stroke="none"/>',
  arrowDown: '<path d="M12 5v14M6.5 13.5 12 19l5.5-5.5"/>',
  arrowLeft: '<path d="M19 12H5M10.5 6.5 5 12l5.5 5.5"/>',
  wave: '<path d="M3 12c1.8-2.2 3.6-2.2 5.4 0s3.6 2.2 5.4 0 3.6-2.2 5.4 0"/>',
  layers: '<path d="m12 4 8 4.5-8 4.5-8-4.5z"/><path d="m4 12.5 8 4.5 8-4.5"/><path d="m4 16.5 8 4.5 8-4.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/>',
  trash: '<path d="M4.5 7h15M9.5 4h5M7 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7"/>',
  edit: '<path d="M14.5 5.5 18.5 9.5 9 19H5v-4z"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
  question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .8c0 1.7-2.5 2.1-2.5 3.7"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/>',
  paperclip: '<path d="m18.5 10.5-7.4 7.4a4.2 4.2 0 0 1-6-6l8.2-8.2a2.8 2.8 0 0 1 4 4L9.5 15.5a1.4 1.4 0 0 1-2-2l6.8-6.8"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M4.5 19h15"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.8"/><circle cx="12" cy="16.2" r=".8" fill="currentColor" stroke="none"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/>',
  maximize: '<path d="M8 4H5a1 1 0 0 0-1 1v3M16 4h3a1 1 0 0 1 1 1v3M8 20H5a1 1 0 0 1-1-1v-3M16 20h3a1 1 0 0 0 1-1v-3"/>',
  shield: '<path d="M12 3.5 5 6.5v5.3c0 4.2 3 7.4 7 8.7 4-1.3 7-4.5 7-8.7V6.5z"/><path d="M12 9v4.5"/><circle cx="12" cy="16" r=".6" fill="currentColor" stroke="none"/>',
  puzzle: '<path d="M14.5 4.5a2 2 0 1 0-4 0H7a1.5 1.5 0 0 0-1.5 1.5v3.5a2 2 0 1 1 0 4V17A1.5 1.5 0 0 0 7 18.5h3.5a2 2 0 1 0 4 0H18a1.5 1.5 0 0 0 1.5-1.5v-3.5a2 2 0 1 1 0-4V6A1.5 1.5 0 0 0 18 4.5z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  arrowRight: '<path d="M5 12h14M13 5l7 7-7 7"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
};

export function svgIcon(name, className = 'ic') {
  const body = PATHS[name] || PATHS.file;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function fileIconName(filename = '', isDir = false) {
  if (isDir) return 'folder';
  const ext = String(filename).split('.').pop()?.toLowerCase() || '';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'].includes(ext)) return 'fileImage';
  if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'kt', 'c', 'cpp', 'h', 'rs', 'go', 'sh', 'bash', 'css', 'html', 'xml', 'json', 'yaml', 'yml', 'sql', 'gradle'].includes(ext)) return 'fileCode';
  return 'file';
}

export function toolIconName(name = '') {
  if (name === 'terminal' || name === 'process') return 'terminal';
  if (name === 'read_file' || name === 'write_file' || name === 'list_files' || name === 'search_files') return 'fileCode';
  if (name === 'browser') return 'globe';
  if (name === 'web_search') return 'search';
  if (name === 'ask_user') return 'question';
  if (name === 'view_image') return 'fileImage';
  return 'layers';
}
