export function parseSha256Sums(text: string): Record<string, string>;

export function updatePackageManifests(opts: {
  rootDir?: string;
  version: string;
  checksums?: Record<string, string>;
}): void;
