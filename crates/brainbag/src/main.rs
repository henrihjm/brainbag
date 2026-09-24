//! The `brainbag` binary. One subcommand today — `serve` — with the future
//! doctor CLI landing beside it in this crate.

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(
    name = "brainbag",
    version,
    about = "Local web dashboard for the basic-memory store"
)]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Serve the dashboard on localhost
    Serve {
        /// Port to listen on
        #[arg(long, default_value_t = 7788)]
        port: u16,
        /// Store root; defaults to ~/basic-memory (env: BRAINBAG_STORE)
        #[arg(long)]
        store: Option<std::path::PathBuf>,
        /// Bind address; loopback only unless --allow-non-loopback is also given
        #[arg(long)]
        bind: Option<String>,
        /// Regenerate the serve token before starting
        #[arg(long, default_value_t = false)]
        rotate_token: bool,
        /// Explicitly allow a non-loopback bind (the dashboard is a local tool)
        #[arg(long, default_value_t = false)]
        allow_non_loopback: bool,
        /// Health-check staleness threshold in days
        #[arg(long, default_value_t = 90)]
        stale_days: u64,
        /// Serve the dashboard export from this directory instead of the embedded one
        #[arg(long)]
        static_dir: Option<std::path::PathBuf>,
    },
}

impl Cmd {
    fn config(&self) -> anyhow::Result<brainbag::ServeConfig> {
        match self {
            Cmd::Serve {
                port,
                store,
                bind,
                rotate_token,
                allow_non_loopback,
                stale_days,
                static_dir,
            } => Ok(brainbag::ServeConfig {
                port: *port,
                store: store
                    .clone()
                    .map(Ok)
                    .unwrap_or_else(brainbag::default_store)?,
                bind: bind.clone().unwrap_or_else(|| "127.0.0.1".to_string()),
                rotate_token: *rotate_token,
                token_path: brainbag::default_token_path()?,
                static_dir: static_dir.clone(),
                allow_non_loopback: *allow_non_loopback,
                stale_days: *stale_days,
            }),
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    match &cli.cmd {
        Cmd::Serve { .. } => brainbag::run(cli.cmd.config()?).await,
    }
}
