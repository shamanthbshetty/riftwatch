//! Backend logging setup.
//!
//! The desktop build runs the backend as a sidecar, so stdout is not a place
//! users can inspect after the fact. Keep the normal stdout layer for local
//! development and CI, and mirror the same events into a rotating JSON-lines
//! file under the platform's application log directory.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tracing_subscriber::fmt::MakeWriter;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

const LOG_FILE_NAME: &str = "riftwatch-backend.log";
const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
const BACKUP_COUNT: usize = 3;
const APP_ID: &str = "com.riftwatch.app";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[allow(dead_code)] // Non-native platform variants are used by the path tests.
enum Platform {
    Windows,
    MacOs,
    Linux,
}

fn log_dir_for(
    platform: Platform,
    app_data: Option<&str>,
    home: Option<&str>,
    xdg_state: Option<&str>,
) -> Result<PathBuf, String> {
    match platform {
        Platform::Windows => {
            let app_data = app_data
                .filter(|v| !v.trim().is_empty())
                .ok_or_else(|| "APPDATA is not set".to_string())?;
            Ok(PathBuf::from(app_data).join(APP_ID).join("logs"))
        }
        Platform::MacOs => {
            let home = home
                .filter(|v| !v.trim().is_empty())
                .ok_or_else(|| "HOME is not set".to_string())?;
            Ok(PathBuf::from(home)
                .join("Library")
                .join("Logs")
                .join(APP_ID))
        }
        Platform::Linux => {
            let state_root = xdg_state
                .filter(|v| !v.trim().is_empty())
                .map(PathBuf::from)
                .or_else(|| {
                    home.filter(|v| !v.trim().is_empty())
                        .map(|h| PathBuf::from(h).join(".local").join("state"))
                })
                .ok_or_else(|| "neither XDG_STATE_HOME nor HOME is set".to_string())?;
            Ok(state_root.join(APP_ID).join("logs"))
        }
    }
}

fn current_log_dir() -> Result<PathBuf, String> {
    #[cfg(target_os = "windows")]
    let platform = Platform::Windows;
    #[cfg(target_os = "macos")]
    let platform = Platform::MacOs;
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let platform = Platform::Linux;

    log_dir_for(
        platform,
        std::env::var("APPDATA").ok().as_deref(),
        std::env::var("HOME").ok().as_deref(),
        std::env::var("XDG_STATE_HOME").ok().as_deref(),
    )
}

fn should_rotate(current_size: u64, incoming_size: usize, limit: u64) -> bool {
    current_size > 0 && current_size.saturating_add(incoming_size as u64) > limit
}

fn rotated_path(path: &Path, index: usize) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|v| v.to_str())
        .unwrap_or(LOG_FILE_NAME);
    path.with_file_name(format!("{}.{}", file_name, index))
}

struct RotatingFile {
    path: PathBuf,
    file: File,
    size: u64,
    limit: u64,
    backups: usize,
}

impl RotatingFile {
    fn open(path: PathBuf, limit: u64, backups: usize) -> io::Result<Self> {
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let size = file.metadata()?.len();
        Ok(Self {
            path,
            file,
            size,
            limit,
            backups,
        })
    }

    fn rotate(&mut self) -> io::Result<()> {
        let oldest = rotated_path(&self.path, self.backups);
        if oldest.exists() {
            fs::remove_file(&oldest)?;
        }
        for index in (1..self.backups).rev() {
            let source = rotated_path(&self.path, index);
            let target = rotated_path(&self.path, index + 1);
            if source.exists() {
                if target.exists() {
                    fs::remove_file(&target)?;
                }
                fs::rename(source, target)?;
            }
        }
        if self.backups > 0 {
            let target = rotated_path(&self.path, 1);
            if target.exists() {
                fs::remove_file(&target)?;
            }
            fs::rename(&self.path, &target)?;
        }
        self.file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)?;
        self.size = 0;
        Ok(())
    }
}

impl Write for RotatingFile {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if should_rotate(self.size, buf.len(), self.limit) {
            self.rotate()?;
        }
        self.file.write_all(buf)?;
        self.size = self.size.saturating_add(buf.len() as u64);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

#[derive(Clone)]
struct LogWriterFactory {
    file: Arc<Mutex<Option<RotatingFile>>>,
}

impl LogWriterFactory {
    fn enabled(file: RotatingFile) -> Self {
        Self {
            file: Arc::new(Mutex::new(Some(file))),
        }
    }

    fn disabled() -> Self {
        Self {
            file: Arc::new(Mutex::new(None)),
        }
    }
}

struct LogWriter {
    file: Arc<Mutex<Option<RotatingFile>>>,
}

impl Write for LogWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let mut guard = self
            .file
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match guard.as_mut() {
            Some(file) => file.write(buf),
            // The log file is optional. Losing it must never stop the backend.
            None => Ok(buf.len()),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        let mut guard = self
            .file
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match guard.as_mut() {
            Some(file) => file.flush(),
            None => Ok(()),
        }
    }
}

impl<'a> MakeWriter<'a> for LogWriterFactory {
    type Writer = LogWriter;

    fn make_writer(&'a self) -> Self::Writer {
        LogWriter {
            file: Arc::clone(&self.file),
        }
    }
}

fn open_log_writer() -> Result<LogWriterFactory, String> {
    let dir = current_log_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {}", dir.display(), e))?;
    let path = dir.join(LOG_FILE_NAME);
    let file = RotatingFile::open(path.clone(), MAX_LOG_BYTES, BACKUP_COUNT)
        .map_err(|e| format!("{}: {}", path.display(), e))?;
    Ok(LogWriterFactory::enabled(file))
}

/// The path the backend writes its log file to.
///
/// The app shows this to users so they can attach the log to a bug report
/// without having to guess where a desktop app keeps its files.
pub fn log_file_path() -> Option<String> {
    current_log_dir()
        .ok()
        .map(|dir| dir.join(LOG_FILE_NAME).to_string_lossy().into_owned())
}

/// Initialize stdout and rotating JSON-lines file logging.
pub fn init() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into());
    let file_writer = match open_log_writer() {
        Ok(writer) => writer,
        Err(error) => {
            eprintln!("riftwatch-backend: file logging disabled: {}", error);
            LogWriterFactory::disabled()
        }
    };

    tracing_subscriber::registry()
        .with(filter)
        .with(tracing_subscriber::fmt::layer())
        .with(
            tracing_subscriber::fmt::layer()
                .json()
                .with_writer(file_writer),
        )
        .init();
}

#[cfg(test)]
#[path = "logging_tests.rs"]
mod tests;
