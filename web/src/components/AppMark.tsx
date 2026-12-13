import appMarkUrl from '../assets/app-mark.svg';

/**
 * A-001, the approved application mark from `docs/project/assets/app-mark.svg`.
 * Shipped by the panel build, so it never depends on an external address.
 */
export function AppMark({ size = 48 }: { size?: number }) {
  return <img src={appMarkUrl} alt="" width={size} height={size} decoding="async" />;
}
