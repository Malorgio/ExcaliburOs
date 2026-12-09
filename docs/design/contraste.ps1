# Porta de tools/contrast.mjs para PowerShell (esta máquina não tem node). Mesmos pares e mesma fórmula.
function Hx([string]$h) { @([Convert]::ToInt32($h.Substring(1,2),16), [Convert]::ToInt32($h.Substring(3,2),16), [Convert]::ToInt32($h.Substring(5,2),16)) }
function Lin([double]$c) { $c = $c / 255; if ($c -le 0.03928) { $c / 12.92 } else { [Math]::Pow(($c + 0.055) / 1.055, 2.4) } }
function Lum($a) { 0.2126*(Lin $a[0]) + 0.7152*(Lin $a[1]) + 0.0722*(Lin $a[2]) }
function Ratio($a, $b) { $x = Lum $a; $y = Lum $b; if ($x -lt $y) { $t=$x; $x=$y; $y=$t }; ($x + 0.05)/($y + 0.05) }
function Mix($a, $b, $t) { @(0,1,2 | ForEach-Object { [Math]::Round($a[$_]*$t + $b[$_]*(1-$t)) }) }
$themes = [ordered]@{
  escuro = @{ bg='#0F1115'; s1='#171A1F'; s2='#22252C'; fg='#F3F4F6'; dim='#9CA3AF'; ac='#38B09D'; acInk='#0B0D12'; acHover='#5CC9B6'; acText='#38B09D'; acFill='#38B09D'; acFillInk='#0B0D12'; acFillHover='#5CC9B6'; toggleOff='#6B7280'; dock=@(15,17,21); dockTr=@(23,26,31); dangerFg='#fca5a5'; dangerBg='#3b1518'; warnFg='#fcd34d'; warnBg='#2a2110' }
  claro  = @{ bg='#F8F9FA'; s1='#FFFFFF'; s2='#F3F4F6'; fg='#111827'; dim='#6B7280'; ac='#30BEBF'; acInk='#0B0D12'; acHover='#2AACAD'; acText='#177475'; acFill='#1A8283'; acFillInk='#ffffff'; acFillHover='#167071'; toggleOff='#828A97'; dock=@(255,255,255); dockTr=@(250,250,251); dangerFg='#b42318'; dangerBg='#fdecec'; warnFg='#7a4b00'; warnBg='#fff7e0' }
}
$falhas = 0
function Linha($lbl, $a, $b, $min) { $r = Ratio $a $b; $ok = $r -ge $min; if (-not $ok) { $script:falhas++ }; "{0} {1:N2}:1 (min {2}) {3}" -f $(if ($ok) {'OK   '} else {'FALHA'}), $r, $min, $lbl }
foreach ($name in $themes.Keys) {
  $t = $themes[$name]; $c = @{}; foreach ($k in $t.Keys) { $c[$k] = if ($t[$k] -is [string]) { Hx $t[$k] } else { $t[$k] } }
  "`n$name"
  Linha 'texto / fundo' $c.fg $c.bg 4.5; Linha 'texto / janela (s1)' $c.fg $c.s1 4.5
  Linha 'texto secundario / fundo' $c.dim $c.bg 4.5; Linha 'texto secundario / janela' $c.dim $c.s1 4.5
  if ($name -eq 'escuro') { Linha 'texto secundario / s2 (hover)' $c.dim $c.s2 4.5 } else { Linha 'texto / s2 (hover)' $c.fg $c.s2 4.5 }
  Linha 'destaque como texto (--ac-text) / janela' $c.acText $c.s1 4.5; Linha 'destaque como texto / fundo' $c.acText $c.bg 4.5; Linha 'destaque como texto / s2' $c.acText $c.s2 4.5; Linha 'foco e contorno / fundo (UI 3:1)' $c.acText $c.bg 3; Linha 'texto / item escolhido (accent-soft)' $c.fg (Mix $c.ac $c.s1 0.1) 4.5; Linha 'tinta sobre destaque (--ac, sem texto longo)' $c.acInk $c.ac 4.5; Linha 'texto sobre preenchimento (botao primario, --ac-fill)' $c.acFillInk $c.acFill 4.5; Linha 'texto sobre preenchimento no hover' $c.acFillInk $c.acFillHover 4.5
  Linha 'toggle desligado / janela (UI 3:1)' $c.toggleOff $c.s1 3; Linha 'toggle desligado / fundo (UI 3:1)' $c.toggleOff $c.bg 3; Linha 'toggle desligado: botao / trilho s2' $c.toggleOff $c.s2 3
  Linha 'icone do Dock / placa (UI 3:1)' (Mix $c.fg $c.dock 0.8) $c.dock 3
  foreach ($wp in @(@(255,255,255), @(0,0,0))) { $bar = Mix $c.dockTr $wp 0.74; Linha "icone do Dock / placa translucida sobre $(if ($wp[0]) {'branco'} else {'preto'})" (Mix $c.fg $bar 0.8) $bar 3 }
  Linha 'perigo' $c.dangerFg $c.dangerBg 4.5; Linha 'aviso' $c.warnFg $c.warnBg 4.5
}
$t = $themes.escuro; $c = @{}; foreach ($k in $t.Keys) { $c[$k] = if ($t[$k] -is [string]) { Hx $t[$k] } else { $t[$k] } }
$soft = Mix $c.ac $c.s1 0.16
"`nbarras e colunas escuras no tema claro"
Linha 'destaque como texto / coluna (bg)' $c.ac $c.bg 4.5; Linha 'destaque como texto / coluna (s1)' $c.ac $c.s1 4.5; Linha 'destaque como texto / hover (s2)' $c.ac $c.s2 4.5
Linha 'destaque como texto / Dock e Albion' $c.ac $c.dock 4.5; Linha 'texto / item escolhido (accent-soft)' $c.fg $soft 4.5; Linha 'texto secundario / item escolhido' $c.dim $soft 4.5
Linha 'tinta sobre destaque (item ativo)' $c.acInk $c.ac 4.5
"(o destaque do claro sobre a coluna escura daria {0:N2}:1)" -f (Ratio (Hx '#30BEBF') $c.s1)
"`nfalhas: $falhas"
