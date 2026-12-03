// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Shared UI primitives. Everything is a semantic element, keyboard reachable
 * and styled through the design tokens in `styles/theme.css`.
 */
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from 'react';
import { useId } from 'react';
import type { IconName } from '../lib/icons';
import { Icon } from '../lib/icons';
import { useApp } from '../state/AppState';

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

// ------------------------------------------------------------------ buttons

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  block?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  block = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 20 : 18;
  return (
    <button
      type={type}
      className={cx('btn', `btn--${variant}`, `btn--${size}`, block && 'btn--block', className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size={iconSize} label={null} /> : icon ? <Icon name={icon} size={iconSize} /> : null}
      {children ? <span className="btn__label">{children}</span> : null}
      {iconRight && !loading ? <Icon name={iconRight} size={iconSize} /> : null}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'variant' | 'icon'> {
  icon: IconName;
  label: string;
  tip?: string;
  tipSide?: 'top' | 'bottom' | 'left';
}

/** Square icon-only button. `label` is always exposed as the accessible name. */
export function IconButton({ icon, label, tip, tipSide = 'bottom', className, ...rest }: IconButtonProps) {
  const button = (
    <Button
      variant="icon"
      aria-label={label}
      title={tip ?? label}
      className={cx('icon-btn', className)}
      icon={icon}
      {...rest}
    />
  );
  if (!tip) return button;
  return (
    <span className={cx('tip', `tip--${tipSide}`)} data-tip={tip}>
      {button}
    </span>
  );
}

// -------------------------------------------------------------------- chips

export type ChipTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'muted';

export function Chip({
  tone = 'neutral',
  children,
  dot = false,
  className,
  icon,
}: {
  tone?: ChipTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
  icon?: IconName;
}) {
  return (
    <span className={cx('chip', `chip--${tone}`, className)}>
      {dot ? <span className="chip__dot" aria-hidden="true" /> : null}
      {icon ? <Icon name={icon} size={13} /> : null}
      <span>{children}</span>
    </span>
  );
}

// --------------------------------------------------------------- progress

export function ProgressBar({
  value,
  tone = 'accent',
  minVisible = 0.015,
  marker,
  label,
  className,
}: {
  /** 0..1 */
  value: number;
  tone?: 'accent' | 'ok' | 'warn' | 'danger';
  /** Minimum visual fraction so a tiny amount still reads as "some data". */
  minVisible?: number;
  /** Optional warning marker position, 0..1. */
  marker?: number | null;
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const visual = clamped > 0 ? Math.max(clamped, minVisible) : 0;
  return (
    <div
      className={cx('progress', `progress--${tone}`, className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-label={label}
    >
      <span className="progress__fill" style={{ width: `${Math.min(100, visual * 100)}%` }} />
      {typeof marker === 'number' && marker >= 0 && marker <= 1 ? (
        <span
          className="progress__marker"
          style={{ left: `${marker * 100}%` }}
          title={label}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ toggles

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}) {
  const generated = useId();
  return (
    <button
      type="button"
      id={id ?? generated}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx('switch', checked && 'is-on')}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={cx('checkbox', checked && 'is-on')}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      {checked ? <Icon name="check" size={12} strokeWidth={2.6} /> : null}
    </button>
  );
}

// ------------------------------------------------------------------- forms

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  onChange,
  options,
  label,
  disabled,
  className,
  id,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  label?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'id'>) {
  const generated = useId();
  return (
    <span className={cx('select-wrap', className)}>
      <select
        id={id ?? generated}
        className="select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        disabled={disabled}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} className="select__chevron" />
    </span>
  );
}

export function TextField({
  label,
  hint,
  error,
  id,
  icon,
  trailing,
  className,
  ...rest
}: {
  label?: string;
  hint?: string;
  error?: string | null;
  id?: string;
  icon?: IconName;
  trailing?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  const generated = useId();
  const inputId = id ?? generated;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={cx('field', error && 'field--error', className)}>
      {label ? (
        <label className="field__label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <div className={cx('input-wrap', trailing ? 'input-wrap--trailing' : null)}>
        {icon ? <Icon name={icon} size={16} className="input-wrap__icon" /> : null}
        <input
          id={inputId}
          className={cx('input', icon && 'input--with-icon')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
        {trailing ? <span className="input-wrap__trailing">{trailing}</span> : null}
      </div>
      {error ? (
        <p className="field__error" id={`${inputId}-error`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field__hint" id={`${inputId}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useApp();
  return (
    <div className="stepper" role="group" aria-label={label}>
      <IconButton
        icon="minus"
        label={t('settings.performance.decrease')}
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        size="sm"
      />
      <span className="stepper__value" aria-live="polite">
        {value}
      </span>
      <IconButton
        icon="plus"
        label={t('settings.performance.increase')}
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        size="sm"
      />
    </div>
  );
}

// -------------------------------------------------------------- navigation

export interface SegmentedItem {
  id: string;
  label: string;
  icon?: IconName;
}

export function Segmented({
  items,
  active,
  onChange,
  ariaLabel,
  className,
}: {
  items: SegmentedItem[];
  active: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div className={cx('segmented', className)} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={active === item.id}
          className={cx('segmented__item', active === item.id && 'is-active')}
          onClick={() => onChange(item.id)}
        >
          {item.icon ? <Icon name={item.icon} size={15} /> : null}
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface FilterItem {
  id: string;
  label: string;
  count?: number;
}

export function FilterChips({
  items,
  active,
  onChange,
  ariaLabel,
}: {
  items: FilterItem[];
  active: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="filter-chips" role="group" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={cx('filter-chip', active === item.id && 'is-active')}
          aria-pressed={active === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {typeof item.count === 'number' ? <span className="filter-chip__count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

// ----------------------------------------------------------------- feedback

export function Spinner({ size = 16, label }: { size?: number; label?: string | null }) {
  return (
    <span className="spinner" role={label ? 'status' : undefined} aria-label={label ?? undefined}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2.5" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cx('skeleton', className)} aria-hidden="true" />;
}

export function EmptyState({
  icon = 'info',
  title,
  hint,
  action,
}: {
  icon?: IconName;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={26} />
      </span>
      <p className="empty-state__title">{title}</p>
      {hint ? <p className="empty-state__hint">{hint}</p> : null}
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state__icon">
        <Icon name="alertTriangle" size={24} />
      </span>
      <p className="error-state__title">{title}</p>
      {hint ? <p className="error-state__hint">{hint}</p> : null}
      {action ? <div className="error-state__action">{action}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ layout

export function PageHeader({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        <h1 className="page-header__title">{title}</h1>
        {subtitle ? <p className="page-header__subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
      {children}
    </header>
  );
}

export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className,
  subtle,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  subtle?: boolean;
}) {
  return (
    <section className={cx('card', 'section-card', subtle && 'section-card--subtle', className)}>
      {title || actions ? (
        <header className="section-card__head">
          <div>
            {title ? <h2 className="section-card__title">{title}</h2> : null}
            {subtitle ? <p className="section-card__subtitle">{subtitle}</p> : null}
          </div>
          {actions ? <div className="section-card__actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function SettingRow({
  title,
  hint,
  children,
  htmlFor,
  stacked,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
  stacked?: boolean;
}) {
  return (
    <div className={cx('setting-row', stacked && 'setting-row--stacked')}>
      <div className="setting-row__text">
        <label className="setting-row__title" htmlFor={htmlFor}>
          {title}
        </label>
        {hint ? <p className="setting-row__hint">{hint}</p> : null}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

export function StatTile({
  icon,
  label,
  value,
  hint,
  tone = 'accent',
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'accent' | 'ok' | 'warn';
}) {
  return (
    <div className={cx('stat-tile', `stat-tile--${tone}`)}>
      <span className="stat-tile__icon">
        <Icon name={icon} size={17} />
      </span>
      <div className="stat-tile__body">
        <span className="stat-tile__label">{label}</span>
        <span className="stat-tile__value">{value}</span>
        {hint ? <span className="stat-tile__hint">{hint}</span> : null}
      </div>
    </div>
  );
}

export function MetaRow({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="meta-row">
      <dt className="meta-row__label">{label}</dt>
      <dd className={cx('meta-row__value', mono && 'mono')}>{children}</dd>
    </div>
  );
}

export function CopyButton({ value, label, ariaLabel }: { value: string; label?: string; ariaLabel: string }) {
  const { copy } = useApp();
  return (
    <IconButton icon="copy" label={ariaLabel} size="sm" onClick={() => void copy(value, label)} />
  );
}

export function LiveDot({ online, label }: { online: boolean; label: string }) {
  return (
    <span className={cx('live-dot-wrap', online ? 'is-online' : 'is-offline')} role="img" aria-label={label}>
      <span className="live-dot" aria-hidden="true" />
    </span>
  );
}

/** Small visual tooltip wrapper; the real accessible name lives on the child button. */
export function Tip({
  label,
  side = 'top',
  children,
}: {
  label: string;
  side?: 'top' | 'bottom' | 'left';
  children: ReactNode;
}) {
  return (
    <span className={cx('tip', `tip--${side}`)} data-tip={label}>
      {children}
    </span>
  );
}
