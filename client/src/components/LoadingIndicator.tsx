import { useLanguage } from '../i18n/LanguageContext';

interface LoadingIndicatorProps {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  fullScreen?: boolean;
}

export function LoadingIndicator({
  label,
  size = 'md',
  fullScreen = false,
}: LoadingIndicatorProps) {
  const { t } = useLanguage();

  const boxSize =
    size === 'sm' ? 'w-14 h-14' : size === 'lg' ? 'w-32 h-32' : 'w-22 h-22';
  const imgSize =
    size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-24 h-24' : 'w-16 h-16';

  const content = (
    <div className="flex flex-col items-center justify-center gap-3 py-6">
      <div className={`relative ${boxSize} flex items-center justify-center`}>
        <div className="absolute inset-0 rounded-full border-4 border-teal-100 border-t-teal-600 animate-spin" />
        <div className="rounded-full bg-white p-1.5 shadow-xs animate-pulse flex items-center justify-center">
          <img
            src="/logo.png"
            alt="নিবাস (Nibash)"
            className={`${imgSize} object-contain`}
          />
        </div>
      </div>
      <span className="text-sm font-bold text-teal-800">{label ?? t('loading')}</span>
    </div>
  );

  if (fullScreen) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        {content}
      </div>
    );
  }

  return content;
}
