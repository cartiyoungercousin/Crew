import { MeshToonMaterial, SphereGeometry } from 'three';
import { toonGradient } from '../../office/scene/style/toon';

/** The soap film: pale blue, mostly clear, never writes depth (bubbles overlap softly) */
export function makeBubbleMaterial(): MeshToonMaterial {
  return new MeshToonMaterial({
    color: '#CBE9FF',
    emissive: '#5A7A99',
    emissiveIntensity: 0.25,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    gradientMap: toonGradient(),
  });
}

export function makeBubbleGeometry(): SphereGeometry {
  return new SphereGeometry(1, 16, 12);
}

export function makeHighlightGeometry(): SphereGeometry {
  return new SphereGeometry(0.2, 8, 6);
}
