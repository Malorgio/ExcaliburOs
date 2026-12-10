# Trava de tokens (decisão #186): espelho em PowerShell de tools/check-tokens.mjs, para máquinas sem node.
# Conta, por CSS de src/styles (menos tokens.css, que define os valores), o que fura o padrão visual:
#   cor    — hex, rgb()/rgba(), hsl()/hsla() escritos à mão
#   sombra — box-shadow de elevação literal (anéis de 1 px "0 0 0 Npx", sombras internas e none/var() não contam)
#   fonte  — font-size fora da escala (12/13/14/16/20/28/40 px, var(--fs-*), inherit, 100%, 1em)
#   tempo  — duração escrita à mão em transition/animation (use --dur-1/--dur/--dur-2)
# Catraca: falha se algum arquivo passar da linha de base (tools/tokens-linha-de-base.json); arquivo novo começa em 0.
# Uso: powershell -File tools/check-tokens.ps1            (sai 1 se piorou)
#      powershell -File tools/check-tokens.ps1 -Atualizar (grava a linha de base atual; só depois de melhorar)
param([switch]$Atualizar)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$estilos = Join-Path $raiz 'src\styles'
$baseArq = Join-Path $PSScriptRoot 'tokens-linha-de-base.json'
$u = New-Object Text.UTF8Encoding $false
$FONTES = @('12px', '13px', '14px', '16px', '20px', '28px', '40px', 'inherit', '100%', '1em')

function Medir([string]$css) {
  $c = [regex]::Replace($css, '/\*[\s\S]*?\*/', '')
  $cor = [regex]::Matches($c, '#[0-9a-fA-F]{3,8}\b').Count + [regex]::Matches($c, '\b(rgba?|hsla?)\(').Count
  $sombra = 0
  foreach ($m in [regex]::Matches($c, 'box-shadow:\s*([^;}]*)')) {
    $v = ($m.Groups[1].Value -replace '\s*!important\s*$', '').Trim()
    if ($v -match '^(none|var\(--[\w-]+\))$' -or $v -match '^inset\b' -or $v -match '^0 0 0 [0-9.]+px') { continue }
    $sombra++
  }
  $fonte = 0
  foreach ($m in [regex]::Matches($c, 'font-size:\s*([^;}]*)')) {
    $v = ($m.Groups[1].Value -replace '\s*!important\s*$', '').Trim()
    if ($v -match '^var\(--fs-' -or $FONTES -contains $v) { continue }
    $fonte++
  }
  $tempo = 0
  foreach ($m in [regex]::Matches($c, '(?<![\w-])(transition|animation)(-duration|-delay)?:\s*([^;}]*)')) {
    $tempo += [regex]::Matches($m.Groups[3].Value, '(?<![\w.-])\d*\.?\d+m?s\b').Count
  }
  [ordered]@{ cor = $cor; sombra = $sombra; fonte = $fonte; tempo = $tempo }
}

$atual = [ordered]@{}
Get-ChildItem $estilos -Recurse -Filter *.css | Sort-Object FullName | ForEach-Object {
  $rel = $_.FullName.Substring($estilos.Length + 1).Replace('\', '/')
  if ($rel -eq 'tokens.css') { return }
  $atual[$rel] = Medir ([IO.File]::ReadAllText($_.FullName, $u))
}

function Json($d) {
  $linhas = foreach ($k in $d.Keys) { $v = $d[$k]; '  "{0}": {{ "cor": {1}, "sombra": {2}, "fonte": {3}, "tempo": {4} }}' -f $k, $v.cor, $v.sombra, $v.fonte, $v.tempo }
  "{`n" + ($linhas -join ",`n") + "`n}`n"
}

if ($Atualizar) {
  [IO.File]::WriteAllText($baseArq, (Json $atual), $u)
  $s = @{ cor = 0; sombra = 0; fonte = 0; tempo = 0 }; foreach ($v in $atual.Values) { foreach ($k in @('cor', 'sombra', 'fonte', 'tempo')) { $s[$k] += $v[$k] } }
  "linha de base gravada: {0} arquivos; cor {1}, sombra {2}, fonte {3}, tempo {4}" -f $atual.Count, $s.cor, $s.sombra, $s.fonte, $s.tempo
  exit 0
}

$base = @{}
if (Test-Path $baseArq) { (Get-Content $baseArq -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $base[$_.Name] = $_.Value } }
$piorou = @(); $melhorou = 0
foreach ($k in $atual.Keys) {
  $b = $base[$k]
  foreach ($cat in @('cor', 'sombra', 'fonte', 'tempo')) {
    $lim = if ($b) { [int]$b.$cat } else { 0 }
    $n = $atual[$k][$cat]
    if ($n -gt $lim) { $piorou += "  {0}: {1} {2} > {3}" -f $k, $cat, $n, $lim }
    elseif ($n -lt $lim) { $melhorou++ }
  }
}
if ($piorou.Count) {
  "Fora do padrão visual (use os tokens de tokens.css / refinamentos.css):"
  $piorou
  exit 1
}
"tokens ok: {0} arquivos dentro da linha de base" -f $atual.Count + $(if ($melhorou) { "; $melhorou contagens melhoraram (rode -Atualizar para apertar a catraca)" } else { '' })
exit 0
