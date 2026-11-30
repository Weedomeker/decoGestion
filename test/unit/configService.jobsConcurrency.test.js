const { expect } = require("chai");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { saveConfig, saveJobsConcurrency, getConfig } = require("../../server/src/services/configService");

// configService lit ./config.json relatif au cwd : on travaille dans un dossier temporaire
// pour ne jamais toucher le vrai config.json.
describe("configService — jobsConcurrency", () => {
  const originalCwd = process.cwd();
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "decogestion-config-"));
    process.chdir(tmpDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("saveJobsConcurrency fusionne sans perdre les autres clés", () => {
    fs.writeFileSync("config.json", JSON.stringify({ vernis: ["MAT"] }));

    saveJobsConcurrency(5);

    expect(getConfig()).to.deep.equal({ vernis: ["MAT"], jobsConcurrency: 5 });
  });

  it("saveConfig (modale Config) conserve la concurrence enregistrée, même si elle envoie une valeur périmée", async () => {
    fs.writeFileSync("config.json", JSON.stringify({ vernis: ["MAT"], jobsConcurrency: 6 }));

    await saveConfig({ vernis: ["MAT", "Brillant"], jobsConcurrency: 2 });

    expect(getConfig()).to.deep.equal({ vernis: ["MAT", "Brillant"], jobsConcurrency: 6 });
  });

  it("linkFolders ne tente pas de lier les valeurs non-string", async () => {
    fs.writeFileSync("config.json", JSON.stringify({ vernis: ["MAT"], jobsConcurrency: 4 }));

    const { linkFolders } = require("../../server/src/services/configService");
    const result = await linkFolders(false);

    expect(result).to.deep.equal({ success: [], failed: [] });
  });

  it("linkFolders lit miresTauro tel quel (objet, sans symlink) ; absent → null", async () => {
    const { state } = require("../../server/src/services/appState");
    const { linkFolders } = require("../../server/src/services/configService");
    const mires = { fendmgr: "192.168.1.160:8891", MaxInk: "\\T\MaxInk" };
    fs.writeFileSync("config.json", JSON.stringify({ miresTauro: mires }));
    expect(await linkFolders(false)).to.deep.equal({ success: [], failed: [] });
    expect(state.miresTauro).to.deep.equal(mires);
    fs.writeFileSync("config.json", JSON.stringify({ vernis: ["MAT"] }));
    await linkFolders(false);
    expect(state.miresTauro).to.equal(null);
  });
});
