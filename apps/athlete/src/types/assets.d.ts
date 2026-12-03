/** Metro resolves image imports to an asset id for <Image source> (also used by @team-impact/ui-primitives/native). */
declare module '*.png' {
  const asset: number;
  export default asset;
}

/** Metro's asset registry (no published types): the web card export reads the logo's URL from it. */
declare module '@react-native/assets-registry/registry' {
  export interface PackagerAsset {
    httpServerLocation: string;
    name: string;
    type: string;
    scales: number[];
    width?: number;
    height?: number;
  }
  export function getAssetByID(assetId: number): PackagerAsset | undefined;
}
