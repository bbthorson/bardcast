import { placeScene, scene } from "@bardcast/brand";

export function Lantern({ lit, width = 26 }: { lit: boolean; width?: number }) {
  return (
    <svg aria-hidden width={width} height={(width * 40) / 26} viewBox="0 0 26 40" style={{ flex: "none", display: "block" }}>
      <path d="M8 9a5 6 0 0 1 10 0" fill="none" stroke={placeScene.wood.dark} strokeWidth={2} />
      <path d="M5 9h16v4H5zM4 33h18v4H4z" fill={placeScene.wood.dark} />
      <path d="M6 13h14v20H6z" fill={lit ? scene.ember : placeScene.glass} stroke={placeScene.wood.dark} strokeWidth={2} />
      {lit && <path d="M13 17c4 5 4 8 0 12c-4 -4 -4 -7 0 -12z" fill={scene.flame[1]} />}
    </svg>
  );
}
