use tauri::WebviewWindow;

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn notes_export_pdf(window: WebviewWindow, file_name: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    use tokio::sync::{mpsc, oneshot};
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows_core::{Interface, HSTRING, PCWSTR};

    if window.label() != "main" {
        return Err("PDF export is only available in the main window".into());
    }

    let (selection_tx, selection_rx) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(file_name)
        .add_filter("PDF", &["pdf"])
        .save_file(move |selection| {
            let _ = selection_tx.send(selection);
        });
    let selection = selection_rx.await.map_err(|error| error.to_string())?;
    let Some(selection) = selection else {
        return Ok(false);
    };
    let path = selection.into_path().map_err(|error| error.to_string())?;

    let (print_tx, mut print_rx) = mpsc::unbounded_channel::<Result<(), String>>();
    window
        .with_webview(move |webview| {
            // Keep all COM calls and interface pointers on the WebView's UI thread.
            let start = || unsafe {
                let core = webview
                    .controller()
                    .CoreWebView2()?
                    .cast::<ICoreWebView2_7>()?;
                let environment = webview.environment().cast::<ICoreWebView2Environment6>()?;
                let settings = environment.CreatePrintSettings()?;
                settings.SetShouldPrintHeaderAndFooter(false)?;
                settings.SetShouldPrintBackgrounds(true)?;
                settings.SetPageWidth(210.0 / 25.4)?;
                settings.SetPageHeight(297.0 / 25.4)?;

                // A separate sender reference lets synchronous start failures keep their error.
                let completion = print_tx.clone();
                let callback =
                    PrintToPdfCompletedHandler::create(Box::new(move |result, printed| {
                        let result = result.map_err(|error| error.to_string()).and_then(|()| {
                            if printed {
                                Ok(())
                            } else {
                                Err("WebView2 could not save the PDF".into())
                            }
                        });
                        let _ = completion.send(result);
                        Ok(())
                    }));
                let path = HSTRING::from(path.as_os_str());
                core.PrintToPdf(PCWSTR(path.as_ptr()), &settings, &callback)
            };

            if let Err(error) = start() {
                let _ = print_tx.send(Err(error.to_string()));
            }
        })
        .map_err(|error| error.to_string())?;
    print_rx
        .recv()
        .await
        .ok_or("WebView2 did not report the PDF export result")??;
    Ok(true)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn notes_export_pdf(_window: WebviewWindow, _file_name: String) -> Result<bool, String> {
    Err("PDF export is currently available on Windows only".into())
}
