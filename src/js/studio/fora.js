// Itens de menu do Estúdio que não fazem sentido neste produto (decisão #163): saem do menu em vez de ficar desabilitados.
// Só valem para item SEM comando: se um dia alguém implementar, o comando ganha e o item volta sozinho.
// Regra: prefixo do id (termina em ".") ou id exato; com `args`, só aquele item. Cada grupo diz por quê.

const G = (motivo, ...regras) => regras.map((r) => (typeof r === 'string' ? { r, motivo } : { ...r, motivo }));

export const FORA = [
  ...G('Vídeo e animação são do Taliesin; o Estúdio edita imagem parada.',
    'file.export.renderVideo', 'file.import.videoFramesToLayers', 'layer.videoLayers.', 'layer.rasterize.video', 'edit.purge.videoCache',
    'view.pixelAspectRatio.', 'view.pixelAspectRatioCorrection', 'window.workspace.motion', 'window.panel.timeline', 'layer.new.frameFromLayers',
    'view.videoRulers'),
  ...G('Pré-impressão (CMYK, perfis ICC, provas, separações, trapping) pede gerenciamento de cor de gráfica que o motor de tela não tem; o Estúdio trabalha em RGB e exporta PDF.',
    'image.mode.cmyk', 'image.mode.lab', 'image.mode.multichannel', 'image.mode.duotone', 'image.trap', 'view.proofSetup', 'view.proofSetup.', 'view.gamutWarning',
    'view.proofColors', 'view.overprint', 'view.overprintPreview', 'view.printTiling', 'edit.colorSettings', 'edit.assignProfile', 'edit.assignProfiles',
    'edit.convertToProfile', 'view.refreshMonitorProfile', 'edit.colors.toCMYK', 'edit.colors.overprintBlack', 'ui.flattenerPresetsDialog',
    'ui.flattenTransparencyDialog', 'edit.flattenerPresets', 'ui.printPresetsDialog', 'file.printPresets.define', 'ui.proofSetupDialog',
    { r: 'file.documentColorMode', args: { mode: 'cmyk' } }, { r: 'edit.blendSpace', args: { space: 'cmyk' } },
    { r: 'file.pdfPreset', args: { preset: 'x1a' } }, { r: 'file.pdfPreset', args: { preset: 'x4' } }, { r: 'edit.preferences', args: { page: 'preto' } },
    { r: 'effect.dialog', args: { q: 'Trap' } }, 'window.panel.separations',
    { r: 'window.panel', args: { panel: 'separations', toggle: true } }, { r: 'window.panel', args: { panel: 'flattenerPreview', toggle: true } }),
  ...G('Recursos do ecossistema de outra empresa (scripts, plug-ins, bibliotecas na nuvem, aprendizado, reconhecimento de fonte na nuvem) que o Excalibur não tem e não vai imitar.',
    'file.automate.createDroplet', 'file.scripts.', 'ui.checkScript', 'ui.runScript', 'plugin.install', 'edit.preferences.plugIns', 'edit.presets.migratePresets',
    'file.new.library', 'window.learn', 'window.helpBar', 'window.panel.contextualTaskBar', 'window.taskBar', 'window.panel.scripts', 'type.retype',
    { r: 'window.panel', args: { panel: 'scriptConsole', toggle: true } }, { r: 'window.panel', args: { panel: 'libraries', toggle: true } },
    { r: 'window.panel', args: { panel: 'retype', toggle: true } }, { r: 'window.workspace', args: { name: 'Automation' } }),
  ...G('Personalizar menus e barras de ferramentas: o Estúdio segue o padrão do sistema e o painel de atalhos já cobre a personalização.',
    'edit.menus', 'edit.toolbar', 'window.toolbarAdvanced', 'window.toolbarColumns', 'window.toolbarCompact', 'window.toolbar.', 'window.quickPenToolbar',
    'edit.preferences.scratchDisks', 'edit.preferences.enhancedControls'),
  ...G('Cada documento é uma aba dentro da janela do app; organizar várias janelas fica com as mesas do Excalibur.',
    'window.arrange', 'window.arrange.', 'window.newWindow', 'window.new'),
  ...G('Fatias de imagem para sites são um fluxo de web antigo; para telas, use Exportar.',
    'layer.newLayerBasedSlice', 'view.show.slices', 'view.snapTo.slices', 'view.lockSlices', 'view.clearSlices', 'object.slice.', 'select.object.slices',
    'view.slices.'),
  ...G('Composição de idiomas do Leste Asiático e do Oriente Médio: o produto é em português; volta se houver tradução para esses idiomas.',
    'type.kinsokuSets.set', 'type.compositeFonts.set', 'type.languageOptions.eastAsianFeatures', 'type.languageOptions.middleEasternFeatures',
    'type.languageOptions.middleEasternAndSouthAsianComposer'),
  ...G('Estrutura XML do fluxo editorial de gráfica, sem uso fora dele.', 'file.importXml', 'view.structure', 'view.taggedFrames'),
];

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Motivo de o item estar fora, ou null. */
export function foraDoProduto(item) {
  for (const f of FORA) {
    const casa = f.r.endsWith('.') ? item.id?.startsWith(f.r) : item.id === f.r;
    if (casa && (!f.args || igual(f.args, item.args))) return f.motivo;
  }
  return null;
}
