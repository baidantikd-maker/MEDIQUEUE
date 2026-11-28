import React, {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { LayoutGroup, motion } from 'framer-motion';
import type { Transition } from 'framer-motion';
import {
  ArrowUpRightIcon,
  DribbbleIcon,
  InstagramIcon,
  LinkedInIcon,
  XIcon,
  YouTubeIcon,
} from './SocialIcons';

/* ------------------------------------------------------------------ *
 * PeekDrawerSlider
 *
 * Faithful standalone port of the Framer "Peek Drawer Slider" component
 * (https://framer.com/m/Peek-Drawer-Slider-rGffyx.js@fBYeraIemYquXPoHgouI)
 * for plain React + framer-motion projects (no `framer` runtime required).
 *
 * - Keeps every original prop name and default value.
 * - Keeps the original variants: "1. Closed" / "2. Open"
 *   (aliases: "I3DP3XXx3" / "Q0RiT2mbv").
 * - Keeps the original spring transitions and layout.
 * - Keeps the inner "NavAndTabController" structure: kicker groups,
 *   8 links in 2 groups, peek tab, bottom social footer.
 * - Renders the backdrop + drawer in a portal so it escapes `overflow`
 *   and `backdrop-filter` ancestors (e.g. a sticky navbar).
 *
 * Additions for proper app integration (opt-in, don't change defaults):
 * - `onLinkClick(href, event)`: called for drawer links + CTA; when
 *   provided, default anchor behavior is prevented. Drawer auto-closes.
 * - `onVariantChange`, `defaultVariant`: variant control.
 * - `onOpenChange(isOpen)`.
 * - `triggerLabel`, `closeOnEscape`, `closeOnBackdropClick`.
 * ------------------------------------------------------------------ */

export type PeekDrawerSliderVariant =
  | '1. Closed'
  | '2. Open'
  /** Original Framer variant ids */
  | 'I3DP3XXx3'
  | 'Q0RiT2mbv';

export interface ToggleButtonBorder {
  borderColor?: string;
  borderStyle?: string;
  borderWidth?: number;
  borderTopWidth?: number;
  borderRightWidth?: number;
  borderBottomWidth?: number;
  borderLeftWidth?: number;
}

export interface PeekDrawerSliderProps {
  /** Variant, controlled. "1. Closed" (default) or "2. Open". */
  variant?: PeekDrawerSliderVariant;
  /** Initial variant when uncontrolled. */
  defaultVariant?: PeekDrawerSliderVariant;
  /** Called whenever the variant changes. */
  onVariantChange?: (variant: '1. Closed' | '2. Open') => void;
  /** Called when the drawer opens/closes. */
  onOpenChange?: (isOpen: boolean) => void;

  /** Show the CTA pill next to the toggle. Default true. */
  showCTAPill?: boolean;
  /** CTA pill label. Default "Book a Call". */
  cTALabel?: string;
  /** CTA pill background. Default "rgb(245, 242, 235)". */
  cTABackground?: string;
  /** CTA pill text color. Default "rgb(20, 14, 12)". */
  cTATextColor?: string;
  /** CTA pill link (href). */
  cTALink?: string;

  /** Toggle button background. Default "rgb(33, 24, 21)". */
  toggleButtonBackground?: string;
  /** Toggle button border. Default "rgba(245, 242, 235, 0.16)". */
  toggleButtonBorder?: string | ToggleButtonBorder;
  /** Toggle icon (bars) color. Default "rgb(245, 242, 235)". */
  toggleIconColor?: string;

  /** Drawer background. Default "rgb(20, 14, 12)". */
  drawerBackground?: string;
  /** Kicker/heading color. Default "rgb(140, 126, 119)". */
  kickerTextColor?: string;
  /** Link color. Default "rgb(245, 242, 235)". */
  primaryLinkColor?: string;
  /** Peek tab background. Default "rgb(212, 255, 63)". */
  peekTabBackground?: string;
  /** Peek tab icon color. Default "rgb(20, 14, 12)". */
  peekTabIconColor?: string;

  /** Group 1 kicker title. Default "Directory". */
  group1Title?: string;
  /** Group 2 kicker title. Default "Practice". */
  group2Title?: string;

  /** Link 1 label. Default "Index". */ link1Label?: string;
  /** Link 1 URL. */ link1URL?: string;
  /** Link 2 label. Default "Archive". */ link2Label?: string;
  /** Link 2 URL. */ link2URL?: string;
  /** Link 3 label. Default "Capabilities". */ link3Label?: string;
  /** Link 3 URL. */ link3URL?: string;
  /** Link 4 label. Default "Lab Notes". */ link4Label?: string;
  /** Link 4 URL. */ link4URL?: string;
  /** Link 5 label. Default "Ethos". */ link5Label?: string;
  /** Link 5 URL. */ link5URL?: string;
  /** Link 6 label. Default "Architects". */ link6Label?: string;
  /** Link 6 URL. */ link6URL?: string;
  /** Link 7 label. Default "Fellowships". */ link7Label?: string;
  /** Link 7 URL. */ link7URL?: string;
  /** Link 8 label. Default "Inquiries". */ link8Label?: string;
  /** Link 8 URL. */ link8URL?: string;

  /** Social footer heading. Default "Channels". */
  socialHeading?: string;
  /** Social icon color. Default "rgb(245, 242, 235)". */
  socialIconColor?: string;
  instagramLink?: string;
  dribbbleLink?: string;
  xLink?: string;
  linkedInLink?: string;
  youTubeLink?: string;

  /** Intrinsic width in px. Default 455. */
  width?: number;
  /** Intrinsic height in px. Default 1000. */
  height?: number;

  /** Called for any drawer link or CTA activation. */
  onLinkClick?: (href: string | undefined, event: React.MouseEvent<HTMLAnchorElement>) => void;
  /** aria-label for the toggle button. Default "Toggle menu". */
  triggerLabel?: string;
  /** Close drawer on Escape. Default true. */
  closeOnEscape?: boolean;
  /** Close drawer when backdrop is tapped. Default true. */
  closeOnBackdropClick?: boolean;

  className?: string;
  style?: React.CSSProperties;
}

/* Original Framer spring transitions */
const transitionDrawer: Transition = { bounce: 0.2, delay: 0, duration: 0.4, type: 'spring' }; // transition1
const transitionShell: Transition = { bounce: 0.18, delay: 0, duration: 0.45, type: 'spring' }; // transition2
const transitionCTAHover: Transition = { bounce: 0.3, delay: 0, duration: 0.4, type: 'spring' }; // transition4
const transitionPeek: Transition = { bounce: 0.14, delay: 0, duration: 0.42, type: 'spring' }; // NavAndTabController transition2
const HOVER_DURATION_S = 0.18; // NavAndTabController transition1 (tween, ease [0.25,0.1,0.25,1])

const FONT_FAMILY = '"Plus Jakarta Sans", "Plus Jakarta Sans Placeholder", sans-serif';

/* Original variant ids */
const CLOSED = 'I3DP3XXx3';
const OPEN = 'Q0RiT2mbv';

const humanReadableVariantMap: Record<string, string> = {
  '1. Closed': CLOSED,
  '2. Open': OPEN,
  Closed: CLOSED,
  Open: OPEN,
};

const resolveVariant = (variant?: PeekDrawerSliderVariant): string =>
  (variant && humanReadableVariantMap[variant]) || variant || CLOSED;

const toggleBorderStyles = (border: string | ToggleButtonBorder | undefined): React.CSSProperties => {
  if (typeof border === 'string' || border == null) {
    return { border: `1px solid ${border ?? 'rgba(245, 242, 235, 0.16)'}` };
  }
  const width = (side?: number) => `${side ?? border.borderWidth ?? 1}px`;
  return {
    borderTopWidth: width(border.borderTopWidth),
    borderRightWidth: width(border.borderRightWidth),
    borderBottomWidth: width(border.borderBottomWidth),
    borderLeftWidth: width(border.borderLeftWidth),
    borderStyle: border.borderStyle ?? 'solid',
    borderColor: border.borderColor ?? 'rgba(245, 242, 235, 0.16)',
  };
};

/* Minimal CSS vendored/adapted from the original `withCSS` output */
const CSS = `
.pds-root, .pds-root * { box-sizing: border-box; }
.pds-root { font-family: ${FONT_FAMILY}; }
.pds-root .pds-hide-scrollbars { scrollbar-width: none; }
.pds-root .pds-hide-scrollbars::-webkit-scrollbar { width: 0px; height: 0px; }
.pds-root .pds-hide-scrollbars::-webkit-scrollbar-thumb { background: transparent; }
.pds-link { text-decoration: none; cursor: pointer; }
.pds-root [data-highlight]:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; border-radius: 4px; }
`;

interface NavRow {
  label: string;
  href?: string;
}

export const PeekDrawerSlider = forwardRef<HTMLDivElement, PeekDrawerSliderProps>(
  function PeekDrawerSlider(props, ref) {
    const {
      variant,
      defaultVariant,
      onVariantChange,
      onOpenChange,
      showCTAPill = true,
      cTALabel = 'Book a Call',
      cTABackground = 'rgb(245, 242, 235)',
      cTATextColor = 'rgb(20, 14, 12)',
      cTALink,
      toggleButtonBackground = 'rgb(33, 24, 21)',
      toggleButtonBorder = 'rgba(245, 242, 235, 0.16)',
      toggleIconColor = 'rgb(245, 242, 235)',
      drawerBackground = 'rgb(20, 14, 12)',
      kickerTextColor = 'rgb(140, 126, 119)',
      primaryLinkColor = 'rgb(245, 242, 235)',
      peekTabBackground = 'rgb(212, 255, 63)',
      peekTabIconColor = 'rgb(20, 14, 12)',
      group1Title = 'Directory',
      group2Title = 'Practice',
      link1Label = 'Index',
      link1URL,
      link2Label = 'Archive',
      link2URL,
      link3Label = 'Capabilities',
      link3URL,
      link4Label = 'Lab Notes',
      link4URL,
      link5Label = 'Ethos',
      link5URL,
      link6Label = 'Architects',
      link6URL,
      link7Label = 'Fellowships',
      link7URL,
      link8Label = 'Inquiries',
      link8URL,
      socialHeading = 'Channels',
      socialIconColor = 'rgb(245, 242, 235)',
      instagramLink,
      dribbbleLink,
      xLink,
      linkedInLink,
      youTubeLink,
      width = 455,
      height = 1000,
      onLinkClick,
      triggerLabel = 'Toggle menu',
      closeOnEscape = true,
      closeOnBackdropClick = true,
      className,
      style,
    } = props;

    const generatedId = useId();
    const layoutId = `pds-${generatedId}`;

    /* Controlled + uncontrolled variant state (mirrors Framer `useStateVariable`) */
    const externalVariant = variant != null ? resolveVariant(variant) : undefined;
    const [uncontrolledVariant, setUncontrolledVariant] = useState<string>(resolveVariant(defaultVariant));
    const currentVariant = externalVariant ?? uncontrolledVariant;
    const isOpen = currentVariant === OPEN;

    const setVariant = useCallback(
      (next: string) => {
        if (externalVariant == null) {
          setUncontrolledVariant(next);
        }
        onVariantChange?.(next === OPEN ? '2. Open' : '1. Closed');
        onOpenChange?.(next === OPEN);
      },
      [externalVariant, onVariantChange, onOpenChange]
    );

    const close = useCallback(() => setVariant(CLOSED), [setVariant]);
    const toggle = useCallback(() => setVariant(isOpen ? CLOSED : OPEN), [isOpen, setVariant]);

    /* Keep drawer state in a ref for key listeners */
    const isOpenRef = useRef(isOpen);
    isOpenRef.current = isOpen;

    useEffect(() => {
      if (!closeOnEscape) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && isOpenRef.current) close();
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [closeOnEscape, close]);

    const [hoveredLink, setHoveredLink] = useState<number | null>(null);

    const group1Links: NavRow[] = [
      { label: link1Label, href: link1URL },
      { label: link2Label, href: link2URL },
      { label: link3Label, href: link3URL },
      { label: link4Label, href: link4URL },
    ].filter((row) => row.label.trim().length > 0);
    const group2Links: NavRow[] = [
      { label: link5Label, href: link5URL },
      { label: link6Label, href: link6URL },
      { label: link7Label, href: link7URL },
      { label: link8Label, href: link8URL },
    ].filter((row) => row.label.trim().length > 0);

    const handleLinkClick = useCallback(
      (href: string | undefined, event: React.MouseEvent<HTMLAnchorElement>) => {
        if (onLinkClick) {
          event.preventDefault();
          onLinkClick(href, event);
        }
        // Drawer auto-closes after navigation (backdrop + links)
        close();
      },
      [onLinkClick, close]
    );

    /* Only render social icons that actually have a destination */
    const socials = useMemo(
      () =>
        [
          { href: instagramLink, label: 'Instagram', Icon: InstagramIcon },
          { href: dribbbleLink, label: 'Dribbble', Icon: DribbbleIcon },
          { href: xLink, label: 'X', Icon: XIcon },
          { href: linkedInLink, label: 'LinkedIn', Icon: LinkedInIcon },
          { href: youTubeLink, label: 'YouTube', Icon: YouTubeIcon },
        ].filter((s) => s.href),
      [instagramLink, dribbbleLink, xLink, linkedInLink, youTubeLink]
    );

    const renderRow = (row: NavRow, index: number) => {
      const isHovered = hoveredLink === index;
      const isDimmed = hoveredLink !== null && !isHovered;
      const lineWidth = hoveredLink === null ? 12 : isHovered ? 24 : 18;

      return (
        <motion.a
          key={`${row.label}-${index}`}
          href={row.href || undefined}
          onClick={(event) => handleLinkClick(row.href, event)}
          onMouseEnter={() => setHoveredLink(index)}
          onMouseLeave={() => setHoveredLink((cur) => (cur === index ? null : cur))}
          onFocus={() => setHoveredLink(index)}
          onBlur={() => setHoveredLink((cur) => (cur === index ? null : cur))}
          className="pds-link"
          data-highlight={true}
          data-framer-name={`Row_${index + 1}`}
          animate={{
            color: isHovered ? '#FFFFFF' : primaryLinkColor,
            opacity: isDimmed ? 0.3 : 1,
          }}
          transition={{ duration: HOVER_DURATION_S, ease: 'easeOut' }}
          style={{
            alignContent: 'center',
            alignItems: 'center',
            display: 'flex',
            flex: 'none',
            flexDirection: 'row',
            flexWrap: 'nowrap',
            gap: 12,
            height: 38,
            justifyContent: 'flex-start',
            padding: 0,
            position: 'relative',
            width: '100%',
          }}
        >
          <motion.span
            aria-hidden="true"
            animate={{
              width: lineWidth,
              opacity: isHovered ? 1 : isDimmed ? 0.35 : 0.55,
            }}
            transition={transitionDrawer}
            style={{
              backgroundColor: primaryLinkColor,
              borderRadius: 2,
              flex: 'none',
              height: 3,
            }}
          />
          <span
            style={{
              flex: '1 0 0px',
              height: 'auto',
              position: 'relative',
              userSelect: 'none',
              whiteSpace: 'pre-wrap',
              width: 1,
              wordBreak: 'break-word',
              wordWrap: 'break-word',
              fontFamily: FONT_FAMILY,
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: -0.44,
              lineHeight: '32px',
            }}
          >
            {row.label}
          </span>
        </motion.a>
      );
    };

    /* Portal overlay: backdrop + drawer (fixed to viewport) */
    const overlay =
      typeof document === 'undefined'
        ? null
        : createPortal(
            <LayoutGroup id={`${layoutId}-overlay`}>
              {/* CanvasBackdropClickCatcher */}
              <motion.div
                data-framer-name="CanvasBackdropClickCatcher"
                data-highlight={true}
                onClick={closeOnBackdropClick ? close : undefined}
                style={{
                  backgroundColor: 'rgba(0, 0, 0, 0)',
                  position: 'fixed',
                  inset: 0,
                  /* Below the sticky header (z-40) so the trigger stays clickable,
                     above page content so backdrop-tap-to-close works. */
                  zIndex: 39,
                  pointerEvents: isOpen ? 'auto' : 'none',
                  cursor: isOpen ? 'pointer' : 'default',
                }}
                initial={false}
                animate={{ opacity: isOpen ? 1 : 0 }}
                transition={transitionDrawer}
                aria-hidden={!isOpen}
              />

              {/* Drawer Viewport Clearance + RightDrawerShell */}
              <div
                data-framer-name="Drawer Viewport Clearance"
                style={{
                  position: 'fixed',
                  top: 0,
                  bottom: 0,
                  left: 44,
                  right: 0,
                  zIndex: 50,
                  pointerEvents: 'none',
                  overflow: 'visible',
                }}
              >
                <motion.div
                  data-framer-name="RightDrawerShell"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    width: 'min(calc(100vw - 44px), 350px)',
                    maxWidth: '100%',
                    overflow: 'visible',
                    pointerEvents: isOpen ? 'auto' : 'none',
                    zIndex: 5,
                  }}
                  initial={false}
                  animate={{ right: isOpen ? 0 : -390 }}
                  transition={transitionShell}
                  aria-hidden={!isOpen}
                >
                  {/* ExternalPeekArrowTab */}
                  <motion.div
                    data-framer-name="ExternalPeekArrowTab"
                    style={{
                      backgroundColor: peekTabBackground,
                      borderBottomLeftRadius: 6,
                      borderTopLeftRadius: 6,
                      color: peekTabIconColor,
                      flex: 'none',
                      height: 36,
                      width: 36,
                      overflow: 'clip',
                      position: 'absolute',
                      right: '100%',
                      top: 145,
                      zIndex: 10,
                    }}
                    transition={transitionPeek}
                    aria-hidden={!isOpen}
                  >
                    <ArrowUpRightIcon style={{ position: 'absolute', left: 11, top: 11 }} size={14} />
                    <ArrowUpRightIcon style={{ position: 'absolute', left: 11, top: 39 }} size={14} />
                  </motion.div>

                  {/* OpaqueDrawerSurface */}
                  <div
                    data-framer-name="OpaqueDrawerSurface"
                    data-hide-scrollbars={true}
                    className="pds-hide-scrollbars"
                    style={{
                      backgroundColor: drawerBackground,
                      alignContent: 'flex-start',
                      alignItems: 'flex-start',
                      display: 'flex',
                      flexDirection: 'column',
                      flexWrap: 'nowrap',
                      justifyContent: 'space-between',
                      position: 'absolute',
                      inset: 0,
                      overflow: 'auto',
                      overflowX: 'hidden',
                      overscrollBehavior: 'contain',
                      padding: '118px 48px 36px 12px',
                      zIndex: 5,
                    }}
                  >
                    {/* MiddleNavigationGroups */}
                    <div
                      data-framer-name="MiddleNavigationGroups"
                      data-highlight={true}
                      style={{
                        alignContent: 'flex-start',
                        alignItems: 'flex-start',
                        display: 'flex',
                        flex: 'none',
                        flexDirection: 'column',
                        flexWrap: 'nowrap',
                        gap: 36,
                        height: 'min-content',
                        justifyContent: 'flex-start',
                        padding: 0,
                        position: 'relative',
                        width: '100%',
                        zIndex: 6,
                      }}
                      onMouseLeave={() => setHoveredLink(null)}
                    >
                      {/* Group 1 */}
                      <div
                        data-framer-name="Group_01"
                        style={{
                          alignContent: 'flex-start',
                          alignItems: 'flex-start',
                          display: 'flex',
                          flex: 'none',
                          flexDirection: 'column',
                          flexWrap: 'nowrap',
                          gap: 0,
                          height: 'min-content',
                          justifyContent: 'flex-start',
                          padding: 0,
                          position: 'relative',
                          width: '100%',
                        }}
                      >
                        <div
                          data-framer-name="Kicker"
                          style={{
                            alignContent: 'flex-start',
                            alignItems: 'flex-start',
                            display: 'flex',
                            flex: 'none',
                            flexDirection: 'column',
                            flexWrap: 'nowrap',
                            gap: 0,
                            height: 'min-content',
                            justifyContent: 'flex-start',
                            padding: '0px 0px 10px 0px',
                            position: 'relative',
                            width: '100%',
                            color: kickerTextColor,
                            fontFamily: FONT_FAMILY,
                            fontSize: 11.5,
                            fontWeight: 400,
                            letterSpacing: 0.92,
                            lineHeight: '16px',
                            textTransform: 'uppercase',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            wordWrap: 'break-word',
                          }}
                        >
                          {group1Title}
                        </div>
                        {group1Links.map((row, i) => renderRow(row, i))}
                      </div>

                      {/* Group 2 */}
                      <div
                        data-framer-name="Group_02"
                        style={{
                          alignContent: 'flex-start',
                          alignItems: 'flex-start',
                          display: 'flex',
                          flex: 'none',
                          flexDirection: 'column',
                          flexWrap: 'nowrap',
                          gap: 0,
                          height: 'min-content',
                          justifyContent: 'flex-start',
                          padding: 0,
                          position: 'relative',
                          width: '100%',
                        }}
                      >
                        <div
                          data-framer-name="Kicker"
                          style={{
                            alignContent: 'flex-start',
                            alignItems: 'flex-start',
                            display: 'flex',
                            flex: 'none',
                            flexDirection: 'column',
                            flexWrap: 'nowrap',
                            gap: 0,
                            height: 'min-content',
                            justifyContent: 'flex-start',
                            padding: '0px 0px 10px 0px',
                            position: 'relative',
                            width: '100%',
                            color: kickerTextColor,
                            fontFamily: FONT_FAMILY,
                            fontSize: 11.5,
                            fontWeight: 500,
                            letterSpacing: 0.92,
                            lineHeight: '16px',
                            textTransform: 'uppercase',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            wordWrap: 'break-word',
                          }}
                        >
                          {group2Title}
                        </div>
                        {group2Links.map((row, i) => renderRow(row, 4 + i))}
                      </div>
                    </div>

                    {/* Minimum Navigation Footer Clearance */}
                    <div
                      aria-hidden={true}
                      style={{
                        display: 'flex',
                        flex: 'none',
                        flexDirection: 'column',
                        gap: 0,
                        height: 24,
                        minHeight: 24,
                        overflow: 'clip',
                        position: 'relative',
                        width: '100%',
                      }}
                    />

                    {/* BottomSocialFooterBlock */}
                    <div
                      data-framer-name="BottomSocialFooterBlock"
                      style={{
                        alignContent: 'flex-start',
                        alignItems: 'flex-start',
                        display: 'flex',
                        flex: 'none',
                        flexDirection: 'column',
                        flexWrap: 'nowrap',
                        gap: 12,
                        height: 'min-content',
                        justifyContent: 'flex-start',
                        padding: 0,
                        position: 'relative',
                        width: '100%',
                        zIndex: 6,
                      }}
                    >
                      <div
                        data-framer-name="Kicker_Channels"
                        style={{
                          color: kickerTextColor,
                          fontFamily: FONT_FAMILY,
                          fontSize: 11.5,
                          fontWeight: 500,
                          letterSpacing: 0.92,
                          lineHeight: '16px',
                          textTransform: 'uppercase',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                          wordWrap: 'break-word',
                          width: '100%',
                        }}
                      >
                        {socialHeading}
                      </div>

                      {socials.length > 0 && (
                        <div
                          data-framer-name="SocialSpotlightRow"
                          style={{
                            alignContent: 'center',
                            alignItems: 'center',
                            display: 'flex',
                            flexDirection: 'row',
                            flexWrap: 'nowrap',
                            gap: 18,
                            height: 28,
                            justifyContent: 'flex-start',
                            overflow: 'visible',
                            padding: 0,
                            position: 'relative',
                            width: 'min-content',
                          }}
                        >
                          {socials.map(({ href, label, Icon }) => (
                            <a
                              key={label}
                              href={href}
                              aria-label={label}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pds-link"
                              style={{
                                alignContent: 'center',
                                alignItems: 'center',
                                color: socialIconColor,
                                display: 'flex',
                                flex: 'none',
                                flexDirection: 'row',
                                gap: 0,
                                height: 20,
                                justifyContent: 'center',
                                padding: 0,
                                position: 'relative',
                                width: 20,
                              }}
                            >
                              <Icon size={16} />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              </div>
            </LayoutGroup>,
            document.body
          );

    return (
      <LayoutGroup id={layoutId}>
        <style>{CSS}</style>
        <motion.div
          ref={ref}
          className={['pds-root', className].filter(Boolean).join(' ')}
          data-framer-name={isOpen ? '2. Open' : '1. Closed'}
          data-framer-component="Peek Drawer Slider"
          style={{
            alignContent: 'flex-start',
            alignItems: 'flex-start',
            display: 'flex',
            flexDirection: 'column',
            flexWrap: 'nowrap',
            gap: 0,
            justifyContent: 'flex-start',
            padding: 0,
            position: 'relative',
            width,
            height,
            minWidth: 0,
            overflow: 'visible',
            ...style,
          }}
          initial={false}
          transition={transitionDrawer}
        >
          {/* TopRightTriggerCluster */}
          <div
            data-framer-name="TopRightTriggerCluster"
            style={{
              alignContent: 'center',
              alignItems: 'center',
              display: 'flex',
              flex: 'none',
              flexDirection: 'row',
              flexWrap: 'nowrap',
              gap: 8,
              height: 'min-content',
              justifyContent: 'flex-end',
              padding: 0,
              pointerEvents: 'auto',
              position: 'absolute',
              right: 0,
              top: 24,
              zIndex: 10,
            }}
          >
            <div
              data-framer-name="Nav button stack"
              style={{
                alignContent: 'center',
                alignItems: 'center',
                display: 'flex',
                flex: 'none',
                flexDirection: 'row',
                flexWrap: 'nowrap',
                gap: 8,
                height: 'min-content',
                justifyContent: isOpen ? 'space-between' : 'center',
                overflow: 'visible',
                padding: 0,
                position: 'relative',
                width: 'min-content',
              }}
            >
              {/* MorePillBtn */}
              {showCTAPill && (
                <motion.a
                  href={cTALink || undefined}
                  onClick={(event) => handleLinkClick(cTALink, event)}
                  className="pds-link"
                  data-border={true}
                  data-framer-name="MorePillBtn"
                  style={{
                    alignContent: 'center',
                    alignItems: 'center',
                    backgroundColor: cTABackground,
                    border: '2px solid rgba(130, 130, 130, 0.25)',
                    borderRadius: 999,
                    boxShadow: '0px 4px 14px 0px rgba(0, 0, 0, 0.18)',
                    color: cTATextColor,
                    display: 'flex',
                    flex: 'none',
                    flexDirection: 'row',
                    flexWrap: 'nowrap',
                    gap: 0,
                    height: 40,
                    justifyContent: 'center',
                    padding: '0px 20px',
                    position: 'relative',
                    width: 'min-content',
                    fontFamily: FONT_FAMILY,
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: -0.13,
                    lineHeight: '1em',
                    userSelect: 'none',
                    whiteSpace: 'pre',
                  }}
                  whileHover={isOpen ? { scale: 0.9 } : undefined}
                  transition={transitionCTAHover}
                >
                  {cTALabel}
                </motion.a>
              )}

              {/* CircleMenuToggleBtn */}
              <motion.div
                role="button"
                tabIndex={0}
                aria-label={triggerLabel}
                aria-expanded={isOpen}
                aria-haspopup="dialog"
                data-border={true}
                data-framer-name="CircleMenuToggleBtn"
                data-highlight={true}
                onClick={toggle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggle();
                  }
                }}
                style={{
                  backgroundColor: toggleButtonBackground,
                  borderRadius: 999,
                  cursor: 'pointer',
                  flex: 'none',
                  height: 40,
                  overflow: 'clip',
                  position: 'relative',
                  width: 40,
                  willChange: 'transform',
                  ...toggleBorderStyles(toggleButtonBorder),
                }}
                whileTap={{ scale: 0.95 }}
                transition={transitionDrawer}
              >
                {/* IconBar_Top */}
                <motion.div
                  data-framer-name="IconBar_Top"
                  style={{
                    backgroundColor: toggleIconColor,
                    borderRadius: 2,
                    flex: 'none',
                    height: 2,
                    left: 13,
                    position: 'absolute',
                    width: 14,
                  }}
                  initial={false}
                  animate={{ top: isOpen ? 19 : 15 }}
                  transition={transitionDrawer}
                />
                {/* IconBar_Middle */}
                <motion.div
                  data-framer-name="IconBar_Middle"
                  style={{
                    backgroundColor: toggleIconColor,
                    borderRadius: 2,
                    flex: 'none',
                    height: 2,
                    left: 13,
                    position: 'absolute',
                    top: 19,
                    width: 14,
                  }}
                />
                {/* IconBar_Bottom */}
                <motion.div
                  data-framer-name="IconBar_Bottom"
                  style={{
                    backgroundColor: toggleIconColor,
                    borderRadius: 2,
                    flex: 'none',
                    height: 2,
                    left: 13,
                    position: 'absolute',
                    width: 14,
                  }}
                  initial={false}
                  animate={{ top: isOpen ? 19 : 23 }}
                  transition={transitionDrawer}
                />
              </motion.div>
            </div>
          </div>

          {overlay}
        </motion.div>
      </LayoutGroup>
    );
  }
);

PeekDrawerSlider.displayName = 'Peek Drawer Slider';

export default PeekDrawerSlider;
