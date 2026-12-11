export interface ExternalDirectoryLink {
  label: string;
  href: string;
}

export const OPERATOR_INFO = {
  organization: '한국센터글로벌네트워크 지식관리실',
  partner: 'P.T Korean Center Indonesia',
  businessNumber: '141-82-83410',
  email: 'master@goguma.app',
} as const;

export const DEVELOPED_APPS: ExternalDirectoryLink[] = [
  { label: 'K-Design.md', href: 'https://kdesign.koreancenter.net' },
  { label: '디지털 명함', href: 'https://eerum.goguma.app' },
  { label: 'AI Podium', href: 'https://aipodium.net' },
  { label: 'AI 앱 기획', href: 'https://goguma.app' },
  { label: 'AI 슬라이드', href: 'https://vibeslide.goguma.app' },
  { label: 'AI 일정관리', href: 'https://vibecalendar.goguma.app' },
];

export const FAMILY_SITES: ExternalDirectoryLink[] = [
  { label: 'Net-to-Dot Movement', href: 'https://nettodot.org' },
  { label: '한국센터글로벌네트워크', href: 'https://koreancenter.net' },
  { label: 'Global K-Edu Community', href: 'https://kedu.koreancenter.net' },
  { label: '인도네시아센터', href: 'https://indonesiacenter.net' },
  { label: '인도네시아 창업지원센터', href: 'https://visas.indonesiacenter.net' },
  { label: '인도네시아 언어 연수', href: 'https://bipa.indonesiacenter.net' },
  { label: '인도네시아 기업 연수', href: 'https://retreat.indonesiacenter.net' },
];
