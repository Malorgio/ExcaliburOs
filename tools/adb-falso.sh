#!/bin/sh
# ADB de mentira para o autoteste do Elo › Espelho (decisão #196): responde como um Android ligado por cabo e anota
# cada chamada em $HOME/adb-falso.log, para o autoteste conferir o que o Elo mandou ao celular.
echo "$*" >> "$HOME/adb-falso.log"
[ "$1" = "-s" ] && shift 2
case "$1" in
  devices) printf 'List of devices attached\nFALSO123               device usb:1-1 product:falso model:Pixel_Falso device:falso transport_id:1\n' ;;
  exec-out) echo 'iVBORw0KGgoAAAANSUhEUgAAAAkAAAATCAIAAADNvrC6AAAAE0lEQVR4nGMw2LcfF2IYlRuRcgB0jB6fNVLjhwAAAABJRU5ErkJggg==' | base64 -D ;;
  shell) shift; case "$*" in
    *query-activities*) printf 'com.whatsapp/.Main\ncom.android.settings/.Settings\n' ;;
    'pm list packages -3') printf 'package:com.whatsapp\n' ;;
    find*) printf 'directory|4096|1700000000|/sdcard/DCIM\nregular file|12|1700000000|/sdcard/nota.txt\n' ;;
  esac ;;
  pull) printf 'do celular\n' > "$3" ;;
  pair) echo "Successfully paired to $2 [guid=adb-FALSO123-xyz]" ;;
  connect) echo "connected to $2" ;;
esac
exit 0
