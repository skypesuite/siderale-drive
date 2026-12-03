// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Accessible three-dot row action menu used by the drive and transfer tables.
 * The trigger is a real button (`aria-haspopup="menu"`), the popover is a
 * `role="menu"` with `role="menuitem"` entries rendered in a portal so it is
 * never clipped by the scrollable table wrapper. Escape and outside clicks
 * close it and it never bubbles the click to the selectable row behind it.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { IconName } from '../lib/icons';
import { Icon } from '../lib/icons';
import { IconButton, cx } from './ui';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  onSelect: () => void;
}

interface MenuAnchor {
  top: number;
  left: number;
}

const MENU_WIDTH = 168;

export function ActionMenu({
  label,
  items,
  disabled,
}: {
  /** Accessible name of the trigger, e.g. "Actions for photo.jpg". */
  label: string;
  items: ActionMenuItem[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const trigger = wrapRef.current?.querySelector('button');
    const rect = trigger?.getBoundingClientRect();
    if (!rect) return;
    const maxLeft = Math.max(8, window.innerWidth - MENU_WIDTH - 8);
    setAnchor({ top: rect.bottom + 4, left: Math.min(Math.max(8, rect.right - MENU_WIDTH), maxLeft) });
    setOpen(true);
  };

  return (
    <span className="row-menu" ref={wrapRef} onClick={(event) => event.stopPropagation()}>
      <IconButton
        icon="more"
        label={label}
        size="sm"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      />
      {open && anchor
        ? createPortal(
            <span
              className="row-menu__popover"
              style={{ top: anchor.top, left: anchor.left }}
              role="menu"
              aria-label={label}
              ref={popoverRef}
            >
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={cx('row-menu__item', item.danger && 'is-danger')}
                  autoFocus={index === 0}
                  onClick={(event) => {
                    event.stopPropagation();
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.icon ? <Icon name={item.icon} size={15} /> : null}
                  <span>{item.label}</span>
                </button>
              ))}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
