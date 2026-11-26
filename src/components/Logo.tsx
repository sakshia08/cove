export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className={`logo mono logo-${size}`} aria-label="cove">
      ~/cove<span className="logo-cursor" aria-hidden />
    </span>
  )
}
