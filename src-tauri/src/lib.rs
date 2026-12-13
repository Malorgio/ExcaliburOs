//! Excalibur OS — backend Tauri v2.
//! Nada pesado inicia no boot: Tor, torrent, Nostr, e-mail e o painel IA só nascem no primeiro uso.

mod adblock;
mod bandeja;
mod ai;
mod claude;
mod modelos;
mod midia;
mod browser;
mod arvore;
mod mudanca;
mod busca;
mod chat;
mod controle;
mod db;
mod documento;
mod escritorio;
mod estudio;
mod conta;
mod contas;
mod marketing;
mod mk_provedor;
mod rede;
mod usb;
mod morse;
mod teams;
mod agenda;
mod arauto;
mod arauto_eventos;
mod arauto_perfil;
mod arauto_rede;
mod arauto_web;
mod organizer;
mod mosaico;
mod cloud;
mod livreiro;
mod planilha;
mod downloads;
mod weather;
mod sysmenu;
mod repos;
mod code;
mod olhar;
mod operador;
mod operador_verbas;
mod estoque;
mod faturamento;
mod parceiros;
mod pdv;
mod utils;
mod files;
mod mesa;
mod foto;
mod fluxo;
mod fluxo_rede;
mod grafo;
mod grafo_mapa;
mod hub;
mod fonte;
mod fonte_local;
mod mail;
mod meet;
mod notes;
mod permissions;
mod pdf;
mod pdf_edit;
mod pdf_ver;
mod scripts;
mod selftest;
mod semaforo;
mod settings;
mod state;
mod system;
mod torrent;
mod tor;
mod taliesin;
mod remux;
mod taliesin_lib;
mod taliesin_mini;
mod bainha;
mod xadrez;
mod lan;
mod nova_script;
mod atalho;

use bainha::comandos;
use state::AppState;
use tauri::webview::WebviewBuilder;
use tauri::window::WindowBuilder;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, RunEvent, WebviewUrl, WindowEvent};

#[cfg(target_os = "macos")]
use tauri::TitleBarStyle;

pub fn run() {
    let _ = system::INICIO.set(std::time::Instant::now());
    let app = tauri::Builder::default()
        // áudio e vídeo do Taliesin: protocolo síncrono (sem a corrida do asset:// que derrubava o app; ver midia.rs),
        // só para a interface — abas da web nunca leem por ele
        .register_uri_scheme_protocol(midia::ESQUEMA, |ctx, req| {
            if ctx.webview_label() != "ui" {
                return tauri::http::Response::builder().status(403).body(Vec::new()).unwrap_or_default();
            }
            midia::atender(&req, "tauri://localhost")
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(atalho::plugin())
        .manage(AppState::default())
        .manage(escritorio::Motores::default())
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return; // miniplayer do Taliesin
            }
            match event {
                WindowEvent::Resized(_) => {
                    let _ = browser::apply_layout(window.app_handle());
                }
                // sozinho, o miniplayer seguraria o Excalibur aberto
                WindowEvent::Destroyed => taliesin_mini::fechar(window.app_handle()),
                _ => {}
            }
        })
        .setup(|app| {
            // primeiro de tudo: qual conta este processo serve (dados, Cofre e pastas dependem disso)
            contas::iniciar(app.handle())?;
            busca::definir(&settings::load(app.handle()).search_engine);
            usb::iniciar(app.handle()); // só se a vigilância de USB estiver ligada
            marketing::iniciar(app.handle()); // envio interrompido fica pausado; agendador só se houver campanha agendada
            agenda::start_alerts(app.handle().clone()); // avisos da Agenda (uma consulta a cada 30 s)
            utils::start(app.handle()); // histórico da área de transferência, só se o usuário ligou
            if let Err(e) = atalho::aplicar(app.handle(), settings::load(app.handle()).global_shortcut) {
                eprintln!("{e}"); // segue sem o atalho
            }
            let mut wb = WindowBuilder::new(app, "main")
                .title("Excalibur")
                .inner_size(1280.0, 800.0)
                .min_inner_size(900.0, 560.0);
            #[cfg(target_os = "macos")]
            {
                wb = wb.title_bar_style(TitleBarStyle::Overlay).hidden_title(true);
            }
            let window = wb.build()?;

            // WebView de interface (dock, barra, páginas internas) cobrindo a janela inteira.
            // As abas web são WebViews filhos criados depois, portanto desenhados por cima.
            let size = window.inner_size()?;
            let f = window.scale_factor()?;
            window.add_child(
                {
                    // sem o tratador nativo de soltar arquivos: no macOS ele engole o `drop` do HTML (Dock, Merlim, Fluxo);
                    // nenhum código usa os eventos nativos de drag-drop do Tauri.
                    let ui = WebviewBuilder::new("ui", WebviewUrl::App("index.html".into()))
                        .auto_resize()
                        .disable_drag_drop_handler()
                        .initialization_script(contas::script_interface()); // conta ativa + localStorage separado por conta
                    #[cfg(feature = "selftest")]
                    let ui = ui.initialization_script(selftest::script());
                    ui
                },
                LogicalPosition::new(0.0, 0.0),
                LogicalSize::new(size.width as f64 / f, size.height as f64 / f),
            )?;
            #[cfg(all(feature = "selftest", target_os = "macos"))]
            if let Some(ui) = app.get_webview("ui") {
                selftest::ignorar_janela_coberta(&ui);
            }

            // Menu nativo: edição (Cmd+C/V/X/Z) e atalhos globais que funcionam com o foco numa aba web.
            let h = app.handle();
            let app_menu = Submenu::with_items(
                h, "Excalibur", true,
                &[
                    &PredefinedMenuItem::about(h, None, None)?,
                    &PredefinedMenuItem::separator(h)?,
                    &PredefinedMenuItem::hide(h, None)?,
                    &PredefinedMenuItem::quit(h, None)?,
                ],
            )?;
            let edit_menu = Submenu::with_items(
                h, "Editar", true,
                &[
                    &PredefinedMenuItem::undo(h, None)?,
                    &PredefinedMenuItem::redo(h, None)?,
                    &PredefinedMenuItem::separator(h)?,
                    &PredefinedMenuItem::cut(h, None)?,
                    &PredefinedMenuItem::copy(h, None)?,
                    &PredefinedMenuItem::paste(h, None)?,
                    &PredefinedMenuItem::select_all(h, None)?,
                ],
            )?;
            let nav_menu = Submenu::with_items(
                h, "Navegação", true,
                &[
                    &MenuItem::with_id(h, "new-tab", "Nova aba", true, Some("CmdOrCtrl+T"))?,
                    &MenuItem::with_id(h, "close-tab", "Fechar aba / janela", true, Some("CmdOrCtrl+W"))?,
                    &MenuItem::with_id(h, "focus-url", "Barra de endereço", true, Some("CmdOrCtrl+L"))?,
                    &MenuItem::with_id(h, "search", "Busca universal", true, Some("CmdOrCtrl+K"))?,
                ],
            )?;
            // espaços e visão geral: no menu nativo para valer também com o foco numa página da Avalon (decisão #57); os ⌃⌥ só no
            // Mac: no Windows Ctrl+Alt é o AltGr e no Linux o GNOME troca de área de trabalho com eles (decisão #131)
            let janela_menu = Submenu::with_items(
                h, "Janela", true,
                &[
                    &MenuItem::with_id(h, "visao", "Visão geral das janelas", true, cfg!(target_os = "macos").then_some("Ctrl+Alt+Up"))?,
                    &MenuItem::with_id(h, "mostrar-mesa", "Mostrar a Mesa", true, cfg!(target_os = "macos").then_some("Ctrl+Alt+D"))?,
                    &MenuItem::with_id(h, "mesa-esq", "Espaço à esquerda", true, cfg!(target_os = "macos").then_some("Ctrl+Alt+Left"))?,
                    &MenuItem::with_id(h, "mesa-dir", "Espaço à direita", true, cfg!(target_os = "macos").then_some("Ctrl+Alt+Right"))?,
                    // janela em foco do Excalibur (decisão #117); no menu nativo para valer com o foco numa página da Avalon
                    &PredefinedMenuItem::separator(h)?,
                    &MenuItem::with_id(h, "janela-max", "Maximizar ou restaurar a janela", true, Some("Ctrl+Cmd+Up"))?,
                    &MenuItem::with_id(h, "janela-foco", "Modo foco", true, Some("Ctrl+Cmd+F"))?,
                    // Modo Excalibur (decisão #134): ⌃⌘E no Mac (vizinho do ⌃⌘F); F11, a tela cheia de sempre, no resto
                    &MenuItem::with_id(h, "modo-excalibur", "Modo Excalibur", true, Some(if cfg!(target_os = "macos") { "Ctrl+Cmd+E" } else { "F11" }))?,
                ],
            )?;
            app.set_menu(Menu::with_items(h, &[&app_menu, &edit_menu, &nav_menu, &janela_menu])?)?;
            app.on_menu_event(|app, event| {
                if !mosaico::on_menu(app, event.id().as_ref()) {
                    let _ = app.emit_to("ui", "menu", event.id().as_ref());
                }
            });

            browser::spawn_hibernator(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // navegador
            browser::browser_set_rect,
            semaforo::janela_semaforo,
            semaforo::modo_excalibur,
            foto::browser_foto,
            browser::browser_suspend,
            browser::tab_new,
            browser::tab_activate,
            browser::tab_close,
            browser::tab_navigate,
            browser::tab_history,
            browser::tab_home,
            browser::tabs_snapshot,
            browser::get_stats,
            browser::suggest,
            browser::toggle_tor,
            browser::tor_verify,
            browser::toggle_clean_mode,
            browser::apply_dark_reader,
            browser::request_page_text,
            browser::privacy_wipe,
            db::history_list,
            db::history_clear,
            db::bookmarks_list,
            db::bookmark_toggle,
            // AI Star
            ai::ai_status,
            modelos::ai_local,
            modelos::ai_local_ligar,
            modelos::ai_local_baixar,
            modelos::ai_local_cancelar,
            modelos::ai_local_remover,
            modelos::ai_provedor,
            ai::ai_send,
            ai::ai_cancel,
            ai::ai_complete,
            ai::ai_msg_add,
            db::conv_list,
            db::conv_new,
            db::conv_rename,
            db::conv_delete,
            db::conv_messages,
            db::msgs_truncate,
            // arquivos / lixeira / dropbox
            files::fs_places,
            files::fs_list,
            files::fs_search,
            files::fs_itens,
            files::fs_mkdir,
            files::fs_rename,
            files::fs_copy,
            files::fs_move,
            files::fs_read_text,
            files::fs_write_text,
            files::fs_trash,
            files::trash_list,
            mesa::mesa_vigiar,
            mesa::fs_receber,
            mesa::fs_info,
            mesa::fs_compactar,
            mesa::fs_extrair,
            files::trash_restore,
            files::trash_delete,
            files::trash_empty,
            files::dropbox_connect,
            files::dropbox_disconnect,
            files::dropbox_connected,
            files::dropbox_list,
            files::dropbox_search,
            files::dropbox_download,
            files::dropbox_upload,
            // configurações / sistema
            settings::settings_get,
            settings::settings_set,
            system::system_stats,
            // notas
            notes::notes_list,
            notes::notes_read,
            notes::notes_write,
            notes::notes_create,
            notes::notes_delete,
            notes::notes_folders,
            notes::notes_search,
            notes::notes_tags,
            notes::notes_backlinks,
            notes::notes_names,
            notes::notes_graph,
            notes::vault_path,
            grafo::grafo_vizinhos,
            grafo_mapa::grafo_mapa,
            olhar::olhar_imagem,
            arvore::acesso_estado,
            arvore::acesso_definir,
            arvore::acesso_compartilhar,
            arvore::acesso_gravacao,
            arvore::acesso_retirar,
            arvore::acesso_abrir,
            arvore::acesso_salvar,
            arvore::selftest_arvore,
            mudanca::mudanca_plano,
            mudanca::mudanca_aplicar,
            mudanca::mudanca_desfazer,
            notes::notes_anexar,
            notes::notes_anexos,
            // PDF
            pdf::pdf_prepare,
            pdf::pdf_text,
            pdf::pdf_bytes,
            // Escritório › PDF (decisão #171)
            pdf_ver::pdf_visor,
            pdf_ver::pdf_pagina,
            pdf_ver::pdf_camada,
            pdf_ver::pdf_sumario,
            pdf_ver::pdf_buscar,
            pdf_edit::pdf_info,
            pdf_edit::pdf_juntar,
            pdf_edit::pdf_paginas,
            pdf_edit::pdf_anotar,
            pdf_edit::pdf_assinar,
            pdf_edit::pdf_gravar,
            // cofre
            comandos::bainha_status,
            comandos::bainha_criar,
            comandos::bainha_desbloquear,
            comandos::bainha_bloquear,
            comandos::bainha_trocar_senha,
            comandos::bainha_kit,
            comandos::bainha_cofres,
            comandos::bainha_cofre_salvar,
            comandos::bainha_cofre_excluir,
            comandos::bainha_itens,
            comandos::bainha_item,
            comandos::bainha_modelo,
            comandos::bainha_item_salvar,
            comandos::bainha_item_estado,
            comandos::bainha_item_favorito,
            comandos::bainha_item_mover,
            comandos::bainha_item_apagar,
            comandos::bainha_esvaziar_lixeira,
            comandos::bainha_revelar,
            comandos::bainha_revelar_historico,
            comandos::bainha_copiar,
            comandos::bainha_copiar_texto,
            comandos::bainha_totp,
            comandos::bainha_gerar,
            comandos::bainha_sentinela,
            comandos::bainha_vazamentos,
            comandos::bainha_importar,
            comandos::bainha_exportar_csv,
            comandos::bainha_backup,
            comandos::bainha_prefs,
            comandos::bainha_prefs_salvar,
            comandos::bainha_migrar_cofre,
            utils::copy_sensitive,
            system::perf_mark,
            system::perf_valor,
            system::perf_modo,
            taliesin::tl_info,
            taliesin_mini::tl_mini_abrir,
            taliesin_mini::tl_mini_estado,
            taliesin_mini::tl_mini_fechar,
            taliesin_mini::tl_mini_acao,
            taliesin::tl_scan,
            taliesin::tl_sub,
            taliesin::tl_history,
            taliesin::tl_history_save,
            taliesin::tl_history_remove,
            taliesin::tl_history_clear,
            taliesin::tl_snapshot,
            taliesin_lib::tl_folders,
            taliesin_lib::tl_folder_add,
            taliesin_lib::tl_folder_pick,
            taliesin_lib::tl_folder_remove,
            taliesin_lib::tl_asset,
            taliesin_lib::tl_lib_scan,
            taliesin_lib::tl_watch,
            taliesin_lib::tl_lib_list,
            taliesin_lib::tl_lib_groups,
            taliesin_lib::tl_media_get,
            taliesin_lib::tl_tags_save,
            taliesin_lib::tl_thumb_save,
            taliesin_lib::tl_mark,
            taliesin_lib::tl_playlists,
            taliesin_lib::tl_playlist_save,
            taliesin_lib::tl_playlist_get,
            taliesin_lib::tl_playlist_delete,
            taliesin_lib::tl_m3u_save,
            taliesin_lib::tl_m3u_load,
            taliesin_lib::tl_play_log,
            taliesin_lib::tl_stats,
            taliesin_lib::tl_remux,
            taliesin_lib::tl_remux_cancel,
            taliesin_lib::tl_online_capas,
            taliesin_lib::tl_online_capa,
            taliesin_lib::tl_online_filme,
            files::asset_liberar,
            atalho::atalho_global_estado,
            nova_script::nova_script,
            // Xadrez
            xadrez::xz_estado,
            xadrez::xz_pgn_gerar,
            xadrez::xz_pgn_ler,
            xadrez::xz_pgn_abrir,
            xadrez::xz_pgn_salvar,
            xadrez::xz_partida_salvar,
            xadrez::xz_partidas,
            xadrez::xz_partida,
            xadrez::xz_partida_favoritar,
            xadrez::xz_partida_apagar,
            xadrez::xz_problemas,
            xadrez::xz_problema_resolvido,
            xadrez::motor::xz_motor_info,
            xadrez::motor::xz_motor_analisar,
            xadrez::lichess::xz_lichess_conta,
            xadrez::lichess::xz_lichess_entrar,
            xadrez::lichess::xz_lichess_sair,
            xadrez::lichess::xz_lichess_diario,
            xadrez::lichess::xz_lichess_partidas,
            xadrez::lichess::xz_lichess_seguir,
            xadrez::lichess::xz_lichess_parar,
            xadrez::lichess::xz_lichess_lance,
            xadrez::lichess::xz_lichess_acao,
            xadrez::lichess::xz_lichess_desafiar_ia,
            xadrez::lichess::xz_lichess_buscar,
            xadrez::lichess::xz_lichess_cancelar_busca,
            bandeja::tray_status,
            bandeja::tray_set_volume,
            bandeja::tray_set_brightness,
            bandeja::tray_set_muted,
            bandeja::tray_wifi_power,
            bandeja::tray_open,
            // chat / reunião
            chat::chat_live,
            meet::meet_open,
            meet::meet_set_rect,
            meet::meet_close,
            meet::meet_state,
            chat::chat_identity,
            chat::chat_send,
            chat::chat_fetch,
            db::contacts_list,
            db::contact_save,
            db::contact_delete,
            // e-mail
            mail::mail_presets,
            mail::mail_conectar,
            mail::mail_esquecer,
            mail::mail_abrir_senha_de_app,
            bainha::preencher::cofre_sugestoes,
            bainha::preencher::cofre_preencher,
            bainha::preencher::cofre_capturar,
            bainha::preencher::cofre_proposta,
            bainha::preencher::cofre_site_teste,
            bainha::preencher::cofre_aba_teste,
            mail::mail_folders,
            mail::mail_list,
            mail::mail_read,
            mail::mail_draft_open,
            mail::mail_draft_save,
            mail::mail_draft_discard,
            mail::mail_attachment_save,
            mail::mail_send,
            // torrent
            torrent::torrent_add,
            torrent::torrent_list,
            // Escritório › Documento
            documento::doc_open,
            documento::doc_save,
            documento::doc_image,
            documento::doc_print,
            chat::chat_send_group,
            cloud::cloud_providers,
            livreiro::lv_list,
            livreiro::lv_add,
            livreiro::lv_scan,
            livreiro::lv_update,
            livreiro::lv_capas,
            livreiro::lv_capa,
            livreiro::lv_remove,
            livreiro::lv_epub_info,
            livreiro::lv_epub_chapter,
            livreiro::lv_highlights,
            livreiro::lv_highlight_save,
            livreiro::lv_highlight_delete,
            livreiro::lv_collections,
            livreiro::lv_collection_create,
            livreiro::lv_collection_rename,
            livreiro::lv_collection_delete,
            mosaico::mosaic_collections,
            mosaico::mosaic_collection_save,
            mosaico::mosaic_collection_delete,
            mosaico::mosaic_pins,
            mosaico::mosaic_pin_update,
            mosaico::mosaic_pin_delete,
            mosaico::mosaic_add_url,
            mosaico::mosaic_add_file,
            mosaico::mosaic_pick_mode,
            mosaico::mosaic_pin_pendente,
            mosaico::mosaic_download,
            organizer::org_plan,
            organizer::org_apply,
            organizer::org_undo,
            organizer::dup_scan,
            organizer::dup_trash,
            agenda::agenda_range,
            agenda::agenda_event_save,
            agenda::agenda_event_delete,
            agenda::reminders_list,
            agenda::reminder_save,
            agenda::reminder_delete,
            agenda::agenda_export,
            agenda::agenda_import,
            teams::teams_list,
            teams::teams_dismissed,
            teams::team_create,
            teams::team_channel_create,
            teams::team_accept,
            teams::team_dismiss,
            teams::team_leave,
            teams::call_room,
            morse::people_list,
            morse::person_save,
            morse::person_delete,
            arauto::ar_state,
            arauto::ar_server,
            arauto::ar_server_create,
            arauto::ar_server_rename,
            arauto::ar_server_edit,
            arauto_perfil::ar_profile,
            arauto_perfil::ar_profile_save,
            arauto::ar_server_delete,
            arauto::ar_channel_create,
            arauto::ar_channel_update,
            arauto::ar_dm_open,
            arauto::ar_messages,
            arauto::ar_thread,
            arauto::ar_send,
            arauto::ar_edit,
            arauto::ar_delete,
            arauto::ar_react,
            arauto::ar_read,
            arauto::ar_search,
            arauto_rede::ar_net_start,
            arauto_rede::ar_net_stop,
            arauto_rede::ar_net_status,
            arauto_rede::ar_presence,
            arauto_rede::ar_servir,
            arauto_rede::ar_invite,
            arauto_web::ar_web_devices,
            arauto_web::ar_web_revoke,
            arauto_web::ar_web_return,
            arauto_web::ar_web_teste,
            arauto_rede::ar_join,
            conta::account_get,
            conta::account_set,
            conta::pin_verify,
            conta::pin_set,
            conta::pin_clear,
            contas::conta_sessao,
            contas::conta_entrar,
            contas::conta_reiniciar,
            contas::contas_listar,
            contas::conta_criar,
            contas::conta_renomear,
            contas::conta_avatar,
            contas::conta_remover,
            estudio::studio_menu,
            estudio::studio_ler,
            estudio::studio_gravar,
            estudio::studio_ortografia,
            estudio::studio_sugestoes,
            estudio::studio_revelar,
            escritorio::office_engine,
            escritorio::office_start,
            escritorio::office_call,
            escritorio::office_close,
            escritorio::office_copy,
            escritorio::office_paste,
            escritorio::office_print,
            escritorio::office_import,
            escritorio::office_export,
            planilha::sheet_open,
            planilha::sheet_save,
            // Controle (finanças)
            controle::controle_list,
            controle::controle_summary,
            controle::controle_save,
            controle::controle_delete,
            controle::controle_export,
            controle::controle_import,
            // Fluxo (quadros)
            fluxo::fluxo_boards,
            fluxo_rede::fluxo_share,
            fluxo_rede::fluxo_unshare,
            fluxo_rede::fluxo_share_people,
            fluxo_rede::fluxo_share_view,
            fluxo::fluxo_board_create,
            fluxo::fluxo_board_from_template,
            fluxo::fluxo_galeria,
            fluxo::fluxo_board_get,
            fluxo::fluxo_board_rename,
            fluxo::fluxo_board_delete,
            fluxo::fluxo_list_create,
            fluxo::fluxo_list_rename,
            fluxo::fluxo_list_delete,
            fluxo::fluxo_list_move,
            fluxo::fluxo_card_create,
            fluxo::fluxo_card_update,
            fluxo::fluxo_card_move,
            fluxo::fluxo_card_delete,
            fluxo::fluxo_export,
            fluxo::fluxo_board_set,
            fluxo::fluxo_archived,
            fluxo::fluxo_label_save,
            fluxo::fluxo_label_delete,
            fluxo::fluxo_card_toggle_label,
            fluxo::fluxo_member_add,
            fluxo::fluxo_member_remove,
            fluxo::fluxo_card_toggle_member,
            fluxo::fluxo_list_archive,
            fluxo::fluxo_list_archive_cards,
            fluxo::fluxo_list_copy,
            fluxo::fluxo_list_sort,
            fluxo::fluxo_card_get,
            fluxo::fluxo_card_copy,
            fluxo::fluxo_card_archive,
            fluxo::fluxo_checklist_add,
            fluxo::fluxo_checklist_rename,
            fluxo::fluxo_checklist_delete,
            fluxo::fluxo_item_add,
            fluxo::fluxo_item_update,
            fluxo::fluxo_item_delete,
            fluxo::fluxo_comment_add,
            fluxo::fluxo_comment_delete,
            fluxo::fluxo_attach_add,
            fluxo::fluxo_attach_delete,
            permissions::site_perms_list,
            permissions::site_perm_set,
            permissions::site_perm_delete,
            torrent::torrent_pause,
            torrent::torrent_resume,
            torrent::torrent_remove,
            // downloads do navegador
            downloads::downloads_list,
            downloads::downloads_clear,
            downloads::downloads_forget,
            weather::weather_get,
            sysmenu::system_about,
            sysmenu::apps_ausentes,
            sysmenu::update_check,
            sysmenu::system_power,
            sysmenu::notify_test,
            utils::util_clip_prefs,
            utils::util_clip_set_prefs,
            utils::util_clips,
            utils::util_clip_copy,
            utils::util_clip_pin,
            utils::util_clip_delete,
            utils::util_clip_clear,
            utils::util_plain_text,
            utils::util_snippets,
            utils::util_snippet_save,
            utils::util_snippet_delete,
            utils::util_snippet_copy,
            utils::util_clean_url,
            utils::util_system,
            utils::util_open_activity,
            utils::util_shelf,
            utils::util_shelf_add,
            utils::util_shelf_remove,
            utils::util_screenshot,
            utils::util_ocr,
            utils::util_copy,
            utils::util_awake_state,
            utils::util_awake,
            utils::util_apps,
            utils::util_app_scan,
            utils::util_uninstall,
            utils::util_caches,
            utils::util_clean,
            utils::util_brew_list,
            utils::util_brew,
            hub::hub_all,
            hub::hub_account_save,
            hub::hub_contact_save,
            hub::hub_lead_save,
            hub::hub_lead_convert,
            hub::hub_opp_save,
            hub::hub_opp_stage,
            hub::hub_activity_save,
            hub::hub_activity_done,
            hub::hub_log_email,
            hub::hub_import,
            hub::hub_delete,
            hub::hub_account_to_operador,
            hub::hub_opp_to_proposal,
            usb::usb_estado,
            usb::usb_inventario,
            usb::usb_configurar,
            usb::usb_homologados,
            usb::usb_homologar,
            usb::usb_eventos,
            usb::usb_audit_add,
            usb::usb_ejetar,
            usb::usb_formatar,
            usb::usb_apagar,
            rede::rede_estado,
            rede::rede_configurar,
            rede::rede_varrer,
            rede::rede_lista,
            rede::rede_historico,
            rede::rede_apelidar,
            rede::rede_marcar,
            rede::rede_esquecer,
            rede::rede_trafego,
            rede::rede_trafego_apps,
            rede::rede_audit_list,
            rede::rede_audit_add,
            marketing::mk_all,
            marketing::mk_count,
            marketing::mk_preview_people,
            marketing::mk_segment_save,
            marketing::mk_email_save,
            marketing::mk_campaign_save,
            marketing::mk_delete,
            marketing::mk_render,
            marketing::mk_settings_save,
            marketing::mk_key_set,
            marketing::mk_provider_save,
            marketing::mk_test_send,
            marketing::mk_send,
            marketing::mk_send_winner,
            marketing::mk_pause,
            marketing::mk_schedule,
            marketing::mk_sync,
            marketing::mk_stats,
            marketing::mk_report_csv,
            marketing::mk_unsubs_add,
            marketing::mk_unsubs_list,
            marketing::mk_unsub_remove,
            marketing::mk_audit_list,
            marketing::mk_audit_add,
            marketing::mk_insights,
            operador::op_company_get,
            operador::op_company_set,
            operador::op_parties,
            operador::op_party_save,
            operador::op_party_delete,
            operador::op_party_merge,
            operador::op_items,
            operador::op_item_save,
            operador::op_item_delete,
            operador::op_proposals,
            operador::op_proposal_save,
            operador::op_proposal_delete,
            operador::op_proposal_accept,
            operador::op_entries,
            operador::op_entry_save,
            operador::op_entry_delete,
            operador::op_employees,
            operador::op_employee_save,
            operador::op_employee_delete,
            operador::op_adjust_save,
            operador::op_adjust_delete,
            operador::op_payroll,
            operador::op_tables_get,
            operador::op_tables_set,
            estoque::op_stock,
            estoque::op_stock_moves,
            estoque::op_stock_move,
            estoque::op_stock_min_set,
            estoque::op_purchases,
            estoque::op_purchase_save,
            estoque::op_purchase_receive,
            estoque::op_purchase_delete,
            faturamento::op_invoices,
            faturamento::op_invoice_save,
            faturamento::op_invoice_from_proposal,
            faturamento::op_invoice_issue,
            faturamento::op_invoice_cancel,
            faturamento::op_invoice_delete,
            pdv::op_sales,
            pdv::op_sale_finish,
            pdv::op_sale_cancel,
            pdv::op_cash_current,
            pdv::op_cash_sessions,
            pdv::op_cash_open,
            pdv::op_cash_move,
            pdv::op_cash_close,
            operador_verbas::op_vacation,
            operador_verbas::op_thirteenth,
            operador_verbas::op_termination,
            fonte::font_catalog,
            fonte::font_catalog_refresh,
            fonte::font_library,
            fonte::font_add,
            fonte::font_file,
            fonte::font_license,
            fonte::font_remove,
            fonte::font_export_css,
            fonte::font_favs,
            fonte::font_fav,
            fonte::font_collections,
            fonte::font_collection_save,
            fonte::font_collection_delete,
            fonte_local::font_faces,
            fonte_local::font_face_bytes,
            fonte_local::font_face_detail,
            fonte_local::font_folders,
            fonte_local::font_folder_add,
            fonte_local::font_folder_remove,
            fonte_local::font_activate,
            fonte_local::font_deactivate,
            code::code_read,
            code::code_create,
            code::code_files,
            code::code_search,
            repos::git_version,
            repos::repo_list,
            repos::repo_add,
            repos::repo_forget,
            repos::repo_create,
            repos::repo_clone,
            repos::repo_status,
            repos::repo_diff,
            repos::repo_stage,
            repos::repo_discard,
            repos::repo_commit,
            repos::repo_undo_commit,
            repos::repo_log,
            repos::repo_show,
            repos::repo_branches,
            repos::repo_branch,
            repos::repo_merge_abort,
            repos::repo_sync,
            repos::git_accounts,
            repos::git_account_connect,
            repos::git_account_disconnect,
            repos::git_remote_repos,
            repos::repo_publish,
            // autoteste (só funciona com a feature `selftest`)
            selftest::selftest_report,
            marketing::mk_selftest_provider,
            usb::usb_selftest_imagem,
            selftest::selftest_probe_tab,
            selftest::selftest_pin_click,
            selftest::selftest_image_button,
            selftest::selftest_download_in_tab,
            selftest::selftest_tab_state,
            selftest::selftest_make_wav,
            selftest::selftest_mini,
        ])
        .build(tauri::generate_context!())
        .expect("erro ao construir o Excalibur");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            let st = handle.state::<AppState>();
            if let Ok(mut child) = st.tor_child.lock() {
                tor::stop(&mut child);
            };
        }
    });
}
