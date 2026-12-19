{
  description = "CF Drop — BYOA static file hosting & sharing on Cloudflare Workers, R2, and Workers KV";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      supportedSystems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
    in
    {
      packages = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          cfdrop = pkgs.stdenvNoCC.mkDerivation {
            pname = "cfdrop";
            version = "0.2.0";
            src = self;

            nativeBuildInputs = [ pkgs.makeWrapper ];

            dontBuild = true;

            installPhase = ''
              runHook preInstall
              mkdir -p $out/lib/cfdrop $out/bin
              cp -r src/cli src/core src/shared src/worker package.json LICENSE README.md $out/lib/cfdrop/
              makeWrapper ${pkgs.nodejs_22}/bin/node $out/bin/cfdrop \
                --add-flags "--disable-warning=ExperimentalWarning --experimental-strip-types $out/lib/cfdrop/src/cli/index.ts"
              runHook postInstall
            '';

            meta = with pkgs.lib; {
              description = "CF Drop — BYOA static file hosting & sharing on Cloudflare Workers, R2, and Workers KV";
              homepage = "https://github.com/synapair/cfdrop";
              license = licenses.mit;
              mainProgram = "cfdrop";
              platforms = platforms.unix;
            };
          };
        in
        {
          default = cfdrop;
          inherit cfdrop;
        });

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.default}/bin/cfdrop";
        };
      });

      devShells = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_22
              pkgs.go
            ];
          };
        });
    };
}
