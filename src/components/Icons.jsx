// Дрібні іконки приладу: 1px лінії, currentColor.
const S = ({ children, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export const SceneIcons = [
  () => <S><circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="2.5" /><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15" /></S>,
  () => <S><path d="M1 4h14M1 6.5h14M1 9h14M1 11.5h14" strokeOpacity=".5" /><circle cx="11.5" cy="8" r="2.2" fill="currentColor" stroke="none" /></S>,
  () => <S><path d="M8 7.5V1.5A6 6 0 0 1 14 7.5Z" /><path d="M7 8.5H1.5A5.5 5.5 0 0 0 7 14Z" /><path d="M8.7 9.2l4 4A5 5 0 0 1 8.7 14.3Z" /></S>,
  () => <S><path d="M2 2v12M6 2v12M10 2v12M14 2v12" strokeDasharray="1.5 1.5" /><path d="M2 11C5 11 5 5 6 5s3 6 4 6 3-7 4-7" /></S>,
  () => <S><rect x="1.5" y="1.5" width="5.5" height="5.5" /><rect x="9" y="1.5" width="5.5" height="5.5" /><rect x="1.5" y="9" width="5.5" height="5.5" /><rect x="9" y="9" width="5.5" height="5.5" fill="currentColor" fillOpacity=".5" /></S>,
  () => <S><rect x="1.5" y="1.5" width="13" height="13" strokeOpacity=".4" /><rect x="1.5" y="1.5" width="4" height="4" fill="currentColor" stroke="none" /><rect x="6" y="6" width="4" height="4" fill="currentColor" stroke="none" /><rect x="10.5" y="10.5" width="4" height="4" fill="currentColor" stroke="none" /></S>,
  () => <S><rect x="3" y="3.5" width="10" height="9" /><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" /><path d="M0.5 8H3M13 8h2.5" /></S>,
  () => <S><path d="M8 8c0-1 1.5-1.5 2-.5s-.5 3-2.5 3S4 8.5 5 6s5-3 6.5-1 1 6.5-3 7.5S1.5 10 2.5 6" /></S>,
];

export const QueryIcons = {
  price: () => <S><ellipse cx="8" cy="4" rx="5.5" ry="2" /><path d="M2.5 4v3c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V4M2.5 7v3c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V7M2.5 10v2c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-2" /></S>,
  time: () => <S><path d="M3.5 1.5h9M3.5 14.5h9M4.5 1.5c0 4 7 4.5 7 6.5s-7 2.5-7 6.5M11.5 1.5c0 4-7 4.5-7 6.5s7 2.5 7 6.5" /></S>,
  mobile: () => <S><rect x="4.5" y="1" width="7" height="14" rx="1.5" /><path d="M7 13h2" /></S>,
  seo: () => <S><circle cx="6.5" cy="6.5" r="4.5" /><path d="M10 10l4.5 4.5M4.5 5.5h4M4.5 7.5h3" /></S>,
  support: () => <S><path d="M8 8c-1.5-2-3-3-4.5-3a3 3 0 0 0 0 6C5 11 6.5 10 8 8s3-3 4.5-3a3 3 0 0 1 0 6C11 11 9.5 10 8 8z" /></S>,
};

export const SoundIcon = ({ on }) => (
  <S><path d="M2 6h2.5L8 3v10L4.5 10H2z" />{on ? <path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.3 6.3 0 0 1 0 9" /> : <path d="M11 6l4 4M15 6l-4 4" />}</S>
);
export const FullIcon = () => <S><path d="M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" /></S>;
export const CalmIcon = ({ on }) => <S><path d="M1 8c2-3 4-3 7 0s5 3 7 0" strokeOpacity={on ? 1 : 0.5} />{on ? null : <path d="M1 4.5c2-2 4-2 7 0s5 2 7 0M1 11.5c2-2 4-2 7 0s5 2 7 0" strokeOpacity=".5" />}</S>;
export const CloseIcon = () => <S size={14}><path d="M3 3l10 10M13 3L3 13" /></S>;
export const MenuIcon = () => <S><path d="M2 4h12M2 8h12M2 12h8" /></S>;
