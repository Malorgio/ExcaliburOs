#!/bin/sh
# dns-sd de mentira para o autoteste do pareamento sem fio por QR do Elo (decisão #214): anuncia, além de um aparelho
# estranho, o celular que leu o QR (o nome vem de $HOME/dnssd-nome.txt, escrito pelo autoteste) e o serviço de conexão
# dele. Anota cada chamada em $HOME/adb-falso.log, junto com o ADB de mentira.
echo "dns-sd $*" >> "$HOME/adb-falso.log"
cab='Timestamp     A/R    Flags  if Domain               Service Type         Instance Name'
case "$1 $2" in
  "-B _adb-tls-pairing._tcp")
    printf 'Browsing for _adb-tls-pairing._tcp.local.\n%s\n 7:40:05.456  Add        3   6 local.               _adb-tls-pairing._tcp. outro-aparelho\n' "$cab"
    sleep 1
    printf ' 7:40:06.456  Add        2   6 local.               _adb-tls-pairing._tcp. %s\n' "$(cat "$HOME/dnssd-nome.txt" 2>/dev/null)" ;;
  "-B _adb-tls-connect._tcp")
    printf '%s\n 7:40:07.000  Add        3   6 local.               _adb-tls-connect._tcp. adb-OUTRO-1\n 7:40:07.000  Add        2   6 local.               _adb-tls-connect._tcp. adb-FALSO123-xyz\n' "$cab" ;;
  "-L outro-aparelho"|"-L adb-OUTRO-1")
    printf ' 7:40:08.000  %s._tcp.local. can be reached at Outro.local.:5555 (interface 6)\n' "$2" ;;
  -L*)
    case "$2" in adb-FALSO*) P=40001 ;; *) P=37099 ;; esac
    printf ' 7:40:08.000  %s._tcp.local. can be reached at Falso-Android.local.:%s (interface 6) Flags: 1\n' "$2" "$P" ;;
  "-G v4")
    case "$3" in Falso-Android.local) IP=192.168.0.77 ;; *) IP=192.168.0.99 ;; esac
    printf ' 7:40:09.000  Add  40000003       6  %s.          %s       120\n' "$3" "$IP" ;;
esac
exec sleep 30 # o dns-sd de verdade não termina sozinho; o Elo o encerra ao achar o que procura
