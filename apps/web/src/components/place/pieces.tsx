import { placeScene as paint, scene } from "@bardcast/brand";
import type { PieceKind, PlaceSetting } from "@bardcast/domain";
import type { ReactElement } from "react";
import { Figure } from "./Figure.js";

/**
 * The shared furniture box. Each piece is drawn around its foot at (0, 0), in
 * scene units, so a template can put it anywhere. `seed` is its position in the
 * template: pieces that vary (figures) use it to look different each time.
 */
export const PIECES: Record<PieceKind, (props: { seed: number }) => ReactElement> = {
  bar: () => (
    <>
      <path d="M-82 -40H82V-26H-82z" fill={paint.wood.light} />
      <path d="M-82 -26H82V0H-82z" fill={paint.wood.mid} />
      <path d="M-40 -26V0M0 -26V0M40 -26V0" stroke={paint.wood.dark} strokeWidth={2} />
      <path d="M-60 -50h9v11h-9zM54 -48h8v9h-8z" fill={paint.bone} />
    </>
  ),
  bench: () => (
    <>
      <path d="M-40 -26H40V-13H-40z" fill={paint.wood.light} />
      <path d="M-40 -13H40V0H-40z" fill={paint.wood.mid} />
      <ellipse cy={-21} cx={24} rx={9} ry={3} fill={paint.bone} />
    </>
  ),
  board: () => (
    <>
      <path d="M-50 -72H50V0H-50z" fill={paint.wood.mid} />
      <path d="M-46 -68H46V-4H-46z" fill={paint.wood.dark} />
    </>
  ),
  book: () => (
    <>
      <path d="M-4 -24H4V0H-4zM-11 -3H11V0H-11z" fill={paint.wood.dark} />
      <path d="M-17 -30L0 -26L17 -30V-23L0 -19L-17 -23z" fill={paint.wood.mid} />
      <path d="M-15 -36Q-7 -37 0 -31Q7 -37 15 -36V-29Q7 -30 0 -25Q-7 -30 -15 -29z" fill={paint.bone} />
      <path d="M0 -31V-25" stroke={paint.wood.light} strokeWidth={1.5} />
    </>
  ),
  door: () => (
    <>
      <path d="M-25 0V-64q25 -26 50 0V0z" fill={paint.wood.mid} />
      <path d="M-12.500 0V-71M0 0V-76M12.500 0V-71" stroke={paint.wood.dark} strokeWidth={2} />
      <circle cx={18} cy={-30} r={3} fill={paint.brass} />
    </>
  ),
  doorway: () => (
    <>
      <path d="M-29 0V-66q29 -28 58 0V0z" fill={paint.wood.mid} />
      <path d="M-23 0V-62q23 -23 46 0V0z" fill={paint.outdoor.sky} />
      <path d="M-23 -26L-15 -50L-7 -28L2 -56L11 -30L18 -46L23 -34V0H-23z" fill={paint.outdoor.trees} />
      <path d="M-5 -24H4L17 0H-17z" fill={paint.outdoor.grass} />
      <circle cx={12} cy={-22} r={11} fill={paint.glow} fillOpacity={0.35} />
      <path d="M12 -16V0" stroke={paint.wood.light} strokeWidth={2} />
      <path d="M9 -27h6v11h-6z" fill={scene.ember} />
    </>
  ),
  figure: ({ seed }) => <Figure look={seed} />,
  fireplace: () => (
    <>
      <path d="M-44 0V-82H44V0z" fill={paint.stone} />
      <path d="M-28 0V-44q28 -26 56 0V0z" fill={paint.soot} />
      <path d="M-50 -82H50v-9H-50z" fill={paint.wood.mid} />
    </>
  ),
  hearth: () => (
    <>
      <defs>
        <radialGradient id="hearth-glow">
          <stop offset="0" stopColor={paint.glow} stopOpacity={0.5} />
          <stop offset="1" stopColor={paint.glow} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle r={150} cy={-4} fill="url(#hearth-glow)" />
      <path d="M-34 0q34 -14 68 0q-34 10 -68 0z" fill={paint.stone} />
      <path d="M-18 -2h36" stroke={paint.amber} strokeWidth={8} strokeLinecap="round" />
      <g className="bc-flame">
        <path d="M0 -46C5 -32 17 -26 14 -10C12 0 -12 0 -14 -10C-16 -22 -6 -29 0 -46Z" fill={scene.flame[0]} />
        <path d="M1 -33C4 -24 10 -19 9 -9C7 -2 -7 -2 -9 -9C-9 -18 -3 -22 1 -33Z" fill={scene.flame[1]} />
        <path d="M0 -20C2 -14 5 -12 5 -7C4 -2 -4 -2 -5 -7C-5 -12 -2 -14 0 -20Z" fill={scene.flame[2]} />
      </g>
    </>
  ),
  log: () => (
    <>
      <path d="M-40 -14H34a7 7 0 0 1 0 14H-40z" fill={paint.wood.mid} />
      <ellipse cx={-40} cy={-7} rx={5} ry={7} fill={paint.wood.light} />
      <path d="M-24 -9H4M10 -5H28" stroke={paint.wood.dark} strokeWidth={2} strokeLinecap="round" />
    </>
  ),
  rug: () => (
    <>
      <path d="M-72 -96H72V60H-72z" fill={paint.rug.fill} />
      <path d="M-63 -87H63V51H-63z" fill="none" stroke={paint.rug.stitch} strokeWidth={2} strokeDasharray="6 6" />
    </>
  ),
  shelf: () => (
    <>
      <path d="M-79 0H79" stroke={paint.wood.mid} strokeWidth={6} />
      <path d="M-70 -3v-14h3v-6h4v6h3v14zM-32 -3v-20h10v20zM6 -3v-14h3v-6h4v6h3v14zM59 -3v-16h11v16z" fill={paint.glass} />
      <path d="M-52 -3v-18h9v18zM-10 -3v-12h9v12zM24 -3v-15h12v15zM44 -3v-20h8v20z" fill={paint.amber} />
    </>
  ),
  stairs: () => (
    <>
      <path d="M-28 -76H26V0H-28z" fill={paint.wood.post} />
      <path d="M-28 -57H26M-28 -38H26M-28 -19H26" stroke={paint.indoor.seam} strokeWidth={3} />
    </>
  ),
  table: () => (
    <>
      <path d="M-42 -20a42 19 0 0 0 84 0v8a42 19 0 0 1 -84 0z" fill={paint.wood.mid} />
      <ellipse cy={-20} rx={42} ry={19} fill={paint.wood.light} />
      <path d="M-12 -33h9v12h-9zM10 -30h9v12h-9z" fill={paint.bone} />
    </>
  ),
  tent: () => (
    <>
      <path d="M-50 0L0 -66L50 0z" fill={paint.canvas.light} />
      <path d="M0 -66L50 0H18z" fill={paint.canvas.dark} />
      <path d="M-14 0L0 -46L14 0z" fill={paint.soot} />
    </>
  ),
};

/** What's behind the pieces, filling the whole scene. */
export const SETTINGS: Record<PlaceSetting, (props: { width: number; height: number }) => ReactElement> = {
  indoor: ({ width, height }) => (
    <>
      <defs>
        <pattern id="place-planks" width={78} height={44} patternUnits="userSpaceOnUse">
          <path d="M0 0H78M0 22H78M20 0V22M58 22V44" stroke={paint.indoor.seam} strokeWidth={1.6} />
        </pattern>
      </defs>
      <path d={`M0 0H${width}V122H0z`} fill={paint.indoor.wall} />
      <path d={`M0 22H${width}`} stroke={paint.wood.post} strokeWidth={8} />
      <path d={`M10 18V122M194 18V122M256 18V122M${width - 6} 18V122`} stroke={paint.wood.post} strokeWidth={9} />
      <path d={`M0 122H${width}V${height}H0z`} fill={paint.indoor.floor} />
      <path d={`M0 122H${width}V${height}H0z`} fill="url(#place-planks)" />
      <path d={`M0 122H${width}`} stroke={paint.indoor.edge} strokeWidth={4} />
    </>
  ),
  outdoor: ({ width, height }) => (
    <>
      <path d={`M0 0H${width}V110H0z`} fill={paint.outdoor.sky} />
      <path d={`M0 110V60L22 24L44 62L70 18L98 64L126 34L150 66L182 22L212 64L240 36L264 66L296 20L326 62L352 32L${width} 66V110z`} fill={paint.outdoor.trees} />
      <path d={`M0 100Q${width / 2} 82 ${width} 100V${height}H0z`} fill={paint.outdoor.ground} />
      <path
        d="M30 200l3 -8l3 8M150 150l3 -8l3 8M248 178l3 -8l3 8M360 236l3 -8l3 8M44 300l3 -8l3 8M210 372l3 -8l3 8M330 384l3 -8l3 8"
        stroke={paint.outdoor.grass}
        strokeWidth={2}
        fill="none"
      />
    </>
  ),
};
