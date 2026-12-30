const { expect } = require("chai");
const {
  fusionnerJob,
  partagerJob,
  lignesAEnregistrer,
} = require("../../server/src/utils/lignesGamesys");

// Cas réel 170279 : deux sous-dossiers Gamesys de même référence partent en un seul job d'impression.
const job = (sousDossier, ex, prix, autres = {}) => ({ cmd: 170279, ref: "94964245", sousDossier, ex, prix, ...autres });

describe("lignesGamesys", () => {
  describe("fusionnerJob()", () => {
    it("additionne les exemplaires et garde quantité et prix de chaque sous-dossier", () => {
      const existant = job("03", 10, 1550.8);
      fusionnerJob(existant, job("02", 10, 1550.8));

      expect(existant.ex).to.equal(20);
      expect(existant.sousDossiers).to.deep.equal(["03", "02"]);
      expect(lignesAEnregistrer(existant)).to.deep.equal([
        { cmd: 170279, sousDossier: "03", ex: 10, prix: 1550.8 },
        { cmd: 170279, sousDossier: "02", ex: 10, prix: 1550.8 },
      ]);
    });

    it("fusionne trois sous-dossiers de quantités différentes", () => {
      const existant = job("00", 1, 100);
      fusionnerJob(existant, job("01", "2", 200));
      fusionnerJob(existant, job("02", 3, 300));

      expect(existant.ex).to.equal(6);
      expect(lignesAEnregistrer(existant).map((l) => [l.sousDossier, l.ex, l.prix])).to.deep.equal([
        ["00", 1, 100],
        ["01", 2, 200],
        ["02", 3, 300],
      ]);
    });

    it("même sous-dossier ajouté deux fois : une seule ligne, prix inchangé", () => {
      const existant = job("03", 1, 100);
      fusionnerJob(existant, job("03", 2, 100));

      expect(lignesAEnregistrer(existant)).to.deep.equal([{ cmd: 170279, sousDossier: "03", ex: 3, prix: 100 }]);
    });

    it("saisie manuelle sans sous-dossier : une seule ligne, comme avant", () => {
      const existant = job(undefined, 1, undefined);
      fusionnerJob(existant, job(undefined, 2, undefined));

      expect(existant.ex).to.equal(3);
      expect(lignesAEnregistrer(existant)).to.deep.equal([
        { cmd: 170279, sousDossier: undefined, ex: 3, prix: undefined },
      ]);
    });

    it("ligne sans sous-dossier : rattachée à celle qui en a un, dans les deux sens", () => {
      const a = job("03", 1, 100);
      fusionnerJob(a, job(undefined, 2, undefined));
      expect(lignesAEnregistrer(a)).to.deep.equal([{ cmd: 170279, sousDossier: "03", ex: 3, prix: 100 }]);

      const b = job(undefined, 2, undefined);
      fusionnerJob(b, job("03", 1, 100));
      expect(lignesAEnregistrer(b)).to.deep.equal([{ cmd: 170279, sousDossier: "03", ex: 3, prix: 100 }]);
    });

    it("crédence dupliquée : compte en panneaux, ex reste en plaques", () => {
      const existant = job("00", 2, 100, { panneaux: 3 });
      fusionnerJob(existant, job("01", 1, 50, { panneaux: 2 }));

      expect(existant.panneaux).to.equal(5);
      expect(existant.ex).to.equal(3);
      expect(lignesAEnregistrer(existant).map((l) => l.ex)).to.deep.equal([3, 2]);
    });

    it("crédences à deux visuels : le 2e panneau garde aussi ses sous-dossiers", () => {
      const existant = job("00", 1, 100, { cmd2: 170279, sousDossier2: "01", prix2: 110 });
      fusionnerJob(existant, job("02", 1, 100, { cmd2: 170300, sousDossier2: "00", prix2: 120 }));

      expect(lignesAEnregistrer(existant, 2)).to.deep.equal([
        { cmd: 170279, sousDossier: "01", ex: 1, prix: 110 },
        { cmd: 170300, sousDossier: "00", ex: 1, prix: 120 },
      ]);
    });
  });

  describe("lignesAEnregistrer()", () => {
    it("job jamais fusionné : sa seule ligne", () => {
      expect(lignesAEnregistrer(job("03", "4", 100))).to.deep.equal([
        { cmd: 170279, sousDossier: "03", ex: 4, prix: 100 },
      ]);
    });

    it("quantité corrigée dans la file : suit le total réel du job", () => {
      const existant = job("03", 10, 1);
      fusionnerJob(existant, job("02", 10, 2));

      expect(lignesAEnregistrer({ ...existant, ex: 22 }).map((l) => [l.sousDossier, l.ex])).to.deep.equal([
        ["03", 10],
        ["02", 12],
      ]);
      expect(lignesAEnregistrer({ ...existant, ex: 14 }).map((l) => [l.sousDossier, l.ex])).to.deep.equal([
        ["03", 10],
        ["02", 4],
      ]);
      // Sous-dossier sans aucun panneau lancé : il reste « A lancer ».
      expect(lignesAEnregistrer({ ...existant, ex: 10 }).map((l) => l.sousDossier)).to.deep.equal(["03"]);
    });
  });

  describe("partagerJob() — prise en stock partielle", () => {
    it("chaque part ne porte que ses sous-dossiers", () => {
      const existant = job("03", 10, 1);
      fusionnerJob(existant, job("02", 10, 2));

      const { stock, production } = partagerJob(existant, 12);

      expect(stock.ex).to.equal(12);
      expect(lignesAEnregistrer(stock).map((l) => [l.sousDossier, l.ex])).to.deep.equal([
        ["03", 10],
        ["02", 2],
      ]);
      expect(production.ex).to.equal(8);
      expect(production.sousDossier).to.equal("02");
      expect(production.sousDossiers).to.deep.equal(["02"]);
      expect(production.prix).to.equal(2);
      expect(lignesAEnregistrer(production).map((l) => [l.sousDossier, l.ex])).to.deep.equal([["02", 8]]);
    });

    it("job jamais fusionné : quantités réparties, le reste inchangé", () => {
      const { stock, production } = partagerJob(job("03", 5, 100), 2);

      expect([stock.ex, production.ex]).to.deep.equal([2, 3]);
      expect([stock.sousDossier, production.sousDossier]).to.deep.equal(["03", "03"]);
      expect([stock.prix, production.prix]).to.deep.equal([100, 100]);
    });

    it("crédence dupliquée : panneaux répartis, ex en plaques", () => {
      const { stock, production } = partagerJob(job("03", 3, 100, { panneaux: 5 }), 2);

      expect([stock.panneaux, stock.ex, production.panneaux, production.ex]).to.deep.equal([2, 1, 3, 2]);
    });
  });
});
