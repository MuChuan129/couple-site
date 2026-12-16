// Hugeicons ArrowLeft02Icon and ArrowRight02Icon from @hugeicons/core-free-icons@4.2.1 (MIT).
// The exact paths from the official Liquid Glass icon example; we only mount these two SVGs.
const paths = {
  left: ['M5.5 12.002H19', 'M10.9999 18.002C10.9999 18.002 4.99998 13.583 4.99997 12.0019C4.99996 10.4208 11 6.00195 11 6.00195'],
  right: ['M18.5 12L4.99997 12', 'M13 18C13 18 19 13.5811 19 12C19 10.4188 13 6 13 6'],
};

export function ExampleArrow({previous}) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" 
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">
    {paths[previous ? 'left' : 'right'].map(path => <path key={path} d={path}/>)}
  </svg>;
}
