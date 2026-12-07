/*
  JMF / JDF d'une mire, sur le modèle de l'envoi Asanti capturé le 30/11/2026
  (DEV\TauroMires\capture\exemples\1_submit_queue_entry.http).
*/
"use strict";
const crypto = require("crypto");

const echapper = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PT = 72 / 25400; // µm → points
const pts = (um) => (um * PT).toFixed(6);
/**
 * Position de l'image : arrondie vers le haut avec 1 µm de marge. La Tauro reconvertit en µm en tronquant
 * (42.519685 pt → Y=14999) : l'image commençait avant la piste (SSmin 15000) et partait en
 * overprint_error, incident 252 (07/12/2026, seule mire jamais lancée à l'impression).
 */
const ptsPosition = (um) => (Math.ceil((um + 1) * PT * 1e6) / 1e6).toFixed(6);
const AGENT = 'AgentName="decoGestion" AgentVersion="1.0"';

/**
 * Résolution de l'image pour le JDF. X (sens du chariot) : celle de l'en-tête .pec. Y : les mires Agfa
 * rangent un passage après l'autre (30 144 lignes = 2 passages de 15 072 à 600 dpi, 63,8 cm) ;
 * FEndMgr calcule la hauteur avec dpi Y × passages.
 */
const resolution = (pec, tache) => [pec.dpiX, pec.dpiY * Math.max(1, Number(tache.NumberOfPasses) || 1)];

function entete(date) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<JMF xmlns="http://www.CIP4.org/JDFSchema_1_1" ${AGENT} DeviceID="DeviceId_TAUROH3300" ICSVersions="Base_L1-1.4 Base_L2-1.4 JMF_L1-1.4" MaxVersion="1.4" SenderID="decoGestion" TimeStamp="${date}" Version="1.4" xmlns:agfa="http://www.agfa.com/w3c/gs/jdf/agfaextensions.xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`;
}

/**
 * o = { mire (fiche.js), pec (pec.js), nom (affiché dans la liste Tauro), urn, job (identifiant émetteur),
 *       retour (URL de decoGestion vue de la Tauro), type (MaxInk | NozzleCheckWhite), support, epaisseur (µm),
 *       throwDistanceOffset (défaut : celui de la mire Agfa), date }
 */
function construireJdf(o) {
  const { mire, pec } = o;
  const t = mire.tache;
  const [resX, resY] = resolution(pec, t);
  const date = o.date || new Date().toISOString().replace(/\.\d+Z$/, "+00:00");
  const larg = Math.round((pec.pxX / resX) * 25400),
    haut = Math.round((pec.pxY / resY) * 25400); // µm
  const feuille = { l: pts(mire.feuille.largeur), h: pts(mire.feuille.hauteur) };
  const x = ptsPosition(mire.position.x),
    y = ptsPosition(mire.position.y);
  const couleurs = [...new Set(pec.noms.map((c) => c.replace(/_\d+$/, "")))];
  const blanc = couleurs.some((c) => /white/i.test(c));
  const qualite = t.Quality ? t.Quality.charAt(0) + t.Quality.slice(1).toLowerCase() : "Standard"; // EXPRESS → Express
  const horo = date.replace(/\D/g, "").slice(2, 14);
  const r = (n) => `r${horo}_${String(n).padStart(6, "0")}`;
  const param = (nom, type, valeur) =>
    valeur === undefined || valeur === null || valeur === ""
      ? ""
      : `\n          <ParamTuple ParamName="${nom}"><ParamValue_${type} value="${echapper(valeur)}"/></ParamTuple>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<JDF xmlns="http://www.CIP4.org/JDFSchema_1_1" Activation="Active" Category="DPW.WideFormat" DescriptiveName="${echapper(o.nom)}" ICSVersions="DPW_L1-1.4 JMF_L2-1.4 Base_L2-1.4 MIS_L1-1.4" ID="n${horo}_1" JobID="decoGestion_Mires" JobPartID="${o.job};Jeti Tauro H 3300 LED" MaxVersion="1.4" Status="Ready" Type="Combined" Types="Imposition Interpreting ColorSpaceConversion Rendering DigitalPrinting" Version="1.4" agfa:ApogeeXJobID="${o.job}" xmlns:agfa="http://www.agfa.com/w3c/gs/jdf/agfaextensions.xsd" agfa:FlowID="" agfa:IsRecurring="false" agfa:JobDescriptiveName="" agfa:OrderNumberDescriptiveName="" agfa:psid="${o.job}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="Combined">
  <AuditPool>
    <Created ${AGENT} ID="a${horo}_1" TimeStamp="${date}"/>
  </AuditPool>
  <ResourcePool>
    <InterpretingParams ${AGENT} Class="Parameter" ID="${r(1)}" Status="Available"/>
    <ColorSpaceConversionParams ${AGENT} Class="Parameter" ID="${r(2)}" Status="Available"/>
    <UsageCounter ${AGENT} Class="Consumable" CounterID="ImpressionsCounter" CounterTypes="Impressions" ID="${r(3)}" Scope="Job" Status="Available"/>
    <RunList ${AGENT} Class="Parameter" ID="${r(4)}" NPage="1" PartIDKeys="Run" Status="Available">
      <RunList IsPage="true" NPage="1" Pages="0" Run="0" Status="Available" agfa:FlatKey="" agfa:ObjectType="ContentObject" agfa:WUNKey="1.1~0">
        <ByteMap BandOrdering="ColorMajor" FrameHeight="${pec.pxY}" FrameWidth="${pec.pxX}" Halftoned="false" Interleaved="false" Resolution="${resX} ${resY}">
          <FileSpec FileVersion="0" MimeType="image/pec" ResourceUsage="RasterFileLocation" UID="${o.urn}" URL="${o.urn}" agfa:ScanDirection="3" agfa:UniqueID="15"/>
          <Band Data="${o.urn}" Height="${pec.pxY}" WasMarked="true" Width="${pec.pxX}"/>
${couleurs.map((c) => `          <PixelColorant ColorantName="${echapper(c)}" PixelDepth="1" agfa:PixelCount="0"/>`).join("\n")}
        </ByteMap>
        <LayoutElement>
          <FileSpec URL="${o.retour}/tauro/mires/?path="/>
        </LayoutElement>
      </RunList>
    </RunList>
    <ColorantControl ${AGENT} Class="Parameter" ID="${r(5)}" ProcessColorModel="DeviceCMYK" Status="Available">
      <ColorPool/>
      <ColorantOrder>
        <SeparationSpec Name="Cyan"/>
        <SeparationSpec Name="Magenta"/>
        <SeparationSpec Name="Yellow"/>
        <SeparationSpec Name="Black"/>${blanc ? '\n        <SeparationSpec Name="White"/>' : ""}
      </ColorantOrder>
    </ColorantControl>
    <Layout ${AGENT} Class="Parameter" ID="${r(6)}" PartIDKeys="SignatureName SheetName Side" Status="Available">
      <Layout SignatureName="1" Status="Available">
        <Layout SheetName="1" SourceWorkStyle="Simplex" Status="Available" SurfaceContentsBox="0 0 ${feuille.l} ${feuille.h}">
          <Layout DescriptiveName="${echapper(o.nom)}_Layout 1" Side="Front" Status="Available" agfa:Name="S0F0F">
            <agfa:PrintTasks>
              <agfa:PrintTask PrintParamsSetID="0">
                <agfa:PrintLayers>${blanc ? '\n                  <agfa:PrintLayer DescriptiveName="prewhite" DigitalSource="FromImage" IsDigital="false" IsSpot="false" PrintLayerID="WHITE"/>' : ""}
                  <agfa:PrintLayer DescriptiveName="CMYK" DigitalSource="FromImage" IsDigital="false" IsSpot="false" PrintLayerID="COLOR"/>
                </agfa:PrintLayers>
              </agfa:PrintTask>
            </agfa:PrintTasks>
            <ContentObject CTM="1 0 0 1 ${x} ${y}" ClipBox="${x} ${y} ${pts(mire.position.x + larg)} ${pts(mire.position.y + haut)}" Ord="0" TrimSize="${pts(larg)} ${pts(haut)}" agfa:Transparent="false"/>
          </Layout>
          <agfa:Sheets>
            <agfa:Sheet IsOverprint="false" SheetBox="0 0 ${feuille.l} ${feuille.h}" SheetID="1F" SheetLay="Left" Side="Front"/>
          </agfa:Sheets>
        </Layout>
      </Layout>
    </Layout>
    <Preview ${AGENT} Class="Parameter" ID="${r(7)}" PartIDKeys="SignatureName SheetName Side" PreviewFileType="PNG" PreviewUsage="ThumbNail" Status="Available">
      <Preview SignatureName="1" Status="Available">
        <Preview SheetName="1" Status="Available">
          <Preview Side="Front" Status="Available" URL="${o.retour}/tauro/mires/apercu/${o.type}.png" agfa:FileVersion="0" agfa:Name="S0F0F"/>
        </Preview>
      </Preview>
    </Preview>
    <Component ${AGENT} Class="Quantity" ComponentType="FinalProduct" ID="${r(8)}" ProductType="Flatwork" Status="Unavailable" agfa:NodeName="LastNode"/>
    <Device ${AGENT} Class="Implementation" DeviceID="DeviceId_TAUROH3300" ID="${r(9)}" Status="Available"/>
    <Media ${AGENT} Brand="${echapper(o.support || "Papier")}" Class="Consumable" Dimension="${feuille.l} ${feuille.h}" ID="${r(10)}" MediaType="Paper" MediaUnit="Sheet" Status="Available" Thickness="${o.epaisseur ?? 150}" Unit="m2"/>
    <DigitalPrintingParams ${AGENT} Class="Parameter" ID="${r(11)}" Sides="OneSidedFront" Status="Available">
      <MediaRef rRef="${r(10)}"/>
    </DigitalPrintingParams>
    <RenderingParams ${AGENT} Class="Parameter" ID="${r(12)}" Status="Available">
      <ObjectResolution Resolution="${resX} ${resY}"/>
    </RenderingParams>
    <Ink ${AGENT} Class="Consumable" ID="${r(13)}" PartIDKeys="Separation" Status="Available" Unit="l">
      <Ink Family="InkJet" InkName="InkJet Cyan" Separation="Cyan"/>
      <Ink Family="InkJet" InkName="InkJet Magenta" Separation="Magenta"/>
      <Ink Family="InkJet" InkName="InkJet Yellow" Separation="Yellow"/>
      <Ink Family="InkJet" InkName="InkJet Black" Separation="Black"/>
      <Ink Family="Primer" InkName="Primer Primer" Separation="Primer"/>
      <Ink Family="InkJet" InkName="InkJet White" Separation="White"/>
    </Ink>
    <agfa:PrintParams ${AGENT} Class="Parameter" ID="${r(14)}" PartIDKeys="PrintParamsSetID" Status="Available">
      <agfa:PrintParams PrintParamsSetID="0">
        <ParamTupleList xmlns="file:///Fluid.xsd">${[
          param("Quality", "String", qualite),
          param("SS_StepFactor", "Integer", t.SS_StepFactor),
          param("ThrowDistanceOffset", "Integer", o.throwDistanceOffset ?? t.ThrowDistanceOffset),
          param("DefaultThrowDistance", "Integer", t.DefaultThrowDistance),
          param("InitialPrintPositionType", "String", "OPTIMAL"),
          param("InputAutomation", "String", "NONE"),
          param("IsHeatSensitive", "Boolean", "false"),
          param("OutputAutomation", "String", "NONE"),
          param("RMFS_Requested", "Boolean", "false"),
          param("SS_StepFactorPreset", "String", "NONE"),
          param("UseAntiStatic", "Boolean", "true"),
          param("UseInputClamping", "Boolean", "true"),
          param("UseOutputClamping", "Boolean", "true"),
          param("Vacuum", "Integer", "50"),
          param("Density_Color", "Integer", t.Density_Color),
          param("CriticalUVWindow", "String", "CLEAR_IMAGE"),
          param("LeadingLampPower", "Integer", t.LeadingLampPower),
          param("MaskingType", "String", t.MaskingType),
          param("MaskingValue", "Integer", t.MaskingValue),
          param("StepMode", "String", "REGULAR"),
          param("TrailingLampPower", "Integer", t.TrailingLampPower),
          param("FastScanResolution", "Integer", t.FastScanResolution),
          param("SlowScanResolution", "Integer", t.SlowScanResolution),
          param("NumberOfPasses", "Integer", t.NumberOfPasses),
          param("UniDirection", "Boolean", t.UniDirection),
        ].join("")}
        </ParamTupleList>
      </agfa:PrintParams>
    </agfa:PrintParams>
    <agfa:DeviceResource ${AGENT} Class="Parameter" ID="${r(15)}" PartIDKeys="SheetName PrintTaskID" Status="Available"/>
    <NodeInfo ${AGENT} Class="Parameter" ID="${r(16)}" JobPriority="50" NodeStatus="Waiting" PartUsage="Implicit" Start="${date}" Status="Available"/>
    <CustomerInfo ${AGENT} Class="Parameter" CustomerJobName="${echapper(o.nom)}" ID="${r(17)}" Status="Available"/>
  </ResourcePool>
  <ResourceLinkPool>
    <InterpretingParamsLink CombinedProcessIndex="1" Usage="Input" rRef="${r(1)}"/>
    <ColorSpaceConversionParamsLink CombinedProcessIndex="2" Usage="Input" rRef="${r(2)}"/>
    <UsageCounterLink CombinedProcessIndex="4" Usage="Input" rRef="${r(3)}"/>
    <RunListLink CombinedProcessIndex="0 4" ProcessUsage="Document" Usage="Input" rRef="${r(4)}"/>
    <ColorantControlLink CombinedProcessIndex="1 2 4" Usage="Input" rRef="${r(5)}"/>
    <LayoutLink CombinedProcessIndex="0 4" Usage="Input" rRef="${r(6)}"/>
    <PreviewLink CombinedProcessIndex="0 1 2 3 4" Usage="Input" rRef="${r(7)}"/>
    <ComponentLink CombinedProcessIndex="4" Usage="Output" agfa:NodeName="LastNode" rRef="${r(8)}">
      <AmountPool>
        <PartAmount Amount="1">
          <Part SheetName="1" SignatureName="1"/>
        </PartAmount>
      </AmountPool>
    </ComponentLink>
    <DeviceLink CombinedProcessIndex="4" Usage="Input" rRef="${r(9)}"/>
    <MediaLink CombinedProcessIndex="3 4" Usage="Input" rRef="${r(10)}"/>
    <DigitalPrintingParamsLink CombinedProcessIndex="4" Usage="Input" rRef="${r(11)}"/>
    <RenderingParamsLink CombinedProcessIndex="3" Usage="Input" rRef="${r(12)}"/>
    <InkLink CombinedProcessIndex="4" Usage="Input" rRef="${r(13)}"/>
    <agfa:PrintParamsLink Usage="Input" rRef="${r(14)}"/>
    <agfa:DeviceResourceLink Usage="Input" rRef="${r(15)}"/>
    <NodeInfoLink CombinedProcessIndex="0 1 2 3 4" Usage="Input" rRef="${r(16)}"/>
    <CustomerInfoLink Usage="Input" rRef="${r(17)}"/>
  </ResourceLinkPool>
</JDF>
`;
}

/**
 * Commande SubmitQueueEntry, sans AcknowledgeURL ni ReturnJMF (contrairement à Asanti) : FEndMgr se fige
 * pendant chaque appel sortant sans réponse (30 s, ou délai de connexion) et retarde alors les jobs
 * d'Asanti, qui les renvoie en double (constaté le 03/12/2026, x2resources et FEndMgr\Logs). Une adresse de
 * rappel vers decoGestion arrêté, ou vers un poste éteint, le bloquerait à chaque état du job pendant 48 h.
 */
function jmfSoumettre({ id, date }) {
  return `${entete(date)}
  <Command ID="${id}" Type="SubmitQueueEntry" xsi:type="CommandSubmitQueueEntry">
    <QueueFilter MaxEntries="1" QueueEntryDetails="None"/>
    <QueueSubmissionParams Hold="false" URL="cid:jdf"/>
  </Command>
</JMF>
`;
}

/** Corps multipart/related : JMF puis JDF (Content-ID <jdf>), comme Asanti. */
function multipart(jmf, jdf) {
  const borne = `-----${crypto.randomBytes(8).toString("hex")}`;
  return Buffer.from(
    `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=${borne}\r\n\r\n\r\n` +
      `--${borne}\r\nContent-Type: application/vnd.cip4-jmf+xml\r\nContent-Disposition: Attachment\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${jmf}\r\n` +
      `--${borne}\r\nContent-Type: application/vnd.cip4-jdf+xml\r\nContent-ID: <jdf>\r\nContent-Disposition: Attachment\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${jdf}\r\n` +
      `--${borne}--\r\n`,
    "utf8",
  );
}

/**
 * Réponse aux messages que FEndMgr envoie à l'émetteur (Acknowledge, Signal Status, Command Resource…) :
 * Response du même type, ReturnCode 0. Une commande compte aussi : répondue sans corps (comme Asanti le
 * fait pour ResourcePull), FEndMgr la renvoie toutes les 30 s et la garde en file de réessai
 * (x2resources\Queued\<adresse>, constaté le 30/11/2026). Message sans contenu : enveloppe JMF vide.
 */
function reponseJmf(corps) {
  const m = /<(Acknowledge|Signal|Command|Query)\b[^>]*\sType="(\w+)"/.exec(String(corps || ""));
  const date = new Date().toISOString().replace(/\.\d+Z$/, "+00:00");
  if (!m) return `${entete(date)}\n</JMF>\n`;
  const id = (/<(?:Acknowledge|Signal|Command|Query)\b[^>]*\sID="([^"]+)"/.exec(corps) || [])[1] || "";
  return `${entete(date)}
  <Response ID="R${Date.now()}" ReturnCode="0" Type="${m[2]}" refID="${echapper(id)}" xsi:type="Response${m[2]}"/>
</JMF>
`;
}

module.exports = { construireJdf, jmfSoumettre, multipart, reponseJmf, resolution };
