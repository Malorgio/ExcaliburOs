param([string]$Root)
$s = Get-ChildItem (Join-Path $Root 'src\styles') -Recurse -Filter *.css
$t = ($s | ForEach-Object { Get-Content $_.FullName -Raw -Encoding UTF8 }) -join "`n"
# sem comentários: "#182" num comentário não é cor (decisão #186)
$t = [regex]::Replace($t, '/\*[\s\S]*?\*/', '')
$semi = [char]59; $brace = [char]125
$val = "([^$semi$brace]+)"
"arquivos css: " + $s.Count
"hex: " + ([regex]::Matches($t, '#[0-9a-fA-F]{3,8}\b')).Count
"box-shadow: " + ([regex]::Matches($t, 'box-shadow')).Count
$r = [regex]::Matches($t, "border-radius:\s*$val") | ForEach-Object { $_.Groups[1].Value.Trim() } | Sort-Object -Unique
"radius distintos: " + $r.Count
$f = [regex]::Matches($t, "font-size:\s*$val") | ForEach-Object { $_.Groups[1].Value.Trim() } | Sort-Object -Unique
"font-size distintos: " + $f.Count
"gradientes: " + ([regex]::Matches($t, 'gradient\(')).Count
"backdrop-filter: " + ([regex]::Matches($t, 'backdrop-filter')).Count
"!important: " + ([regex]::Matches($t, '!important')).Count
$j = (Get-ChildItem (Join-Path $Root 'src\js') -Recurse -Filter *.js | ForEach-Object { Get-Content $_.FullName -Raw -Encoding UTF8 }) -join "`n"
"style inline no JS: " + ([regex]::Matches($j, "style: '")).Count
"font-size:11px inline: " + ([regex]::Matches($j, "font-size:\s?11px")).Count
$b = [regex]::Matches($t, '\.[a-z]{0,6}-?btn[a-z-]*\b') | ForEach-Object { $_.Value } | Sort-Object -Unique
"classes de botao: " + $b.Count + " -> " + ($b -join ' ')
