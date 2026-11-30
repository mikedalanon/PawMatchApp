import React, { useEffect } from 'react';

interface SliderDrawerProps {
  open: boolean;
  wide?: boolean;
  eyebrow: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const SliderDrawer: React.FC<SliderDrawerProps> = ({
  open,
  wide = false,
  eyebrow,
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  onClose,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`slider-scrim ${open ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`slider ${open ? 'open' : ''} ${wide ? 'slider--wide' : ''}`}
        role="region"
        aria-label={title}
        aria-hidden={!open}
      >
        <div className="slider__grab" aria-hidden="true" />
        <header className="slider__header">
          <div className="slider__header-left">
            {onBack && (
              <button
                type="button"
                className="btn btn--quiet btn--sm"
                onClick={onBack}
                aria-label={backLabel}
              >
                &larr; {backLabel}
              </button>
            )}
            <div>
              <span className="slider__eyebrow">{eyebrow}</span>
              <h2 className="slider__title">{title}</h2>
              {subtitle && <p className="slider__subtitle">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Close panel"
            onClick={onClose}
          >
            &times;
          </button>
        </header>
        <div className="slider__body">{children}</div>
      </aside>
    </>
  );
};
