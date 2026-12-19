// Integration tests for the download pipeline.
//
// These live outside the crate (rather than in a `#[cfg(test)] mod`) on
// purpose: Cargo's `rustc-link-arg-tests` instruction - the one that puts
// the Windows application manifest into the test binary - only applies to
// integration test targets. Without the manifest the harness cannot resolve
// `TaskDialogIndirect` from `comctl32` and dies with
// STATUS_ENTRYPOINT_NOT_FOUND before any test runs.

use app_lib::downloads::{
    download_hls_to, estimate_hls_total, first_media_url, local_playlist, safe_component,
    steady_progress, title_folder, DownloadEntry, DownloadKind, DownloadManifest, LocalPlaylist,
    VideoPart,
};
use app_lib::rsc_candidates;
use std::io::{Read, Write};

/// A tiny HTTP server that answers the requests of the download test.
fn serve(routes: Vec<(String, Vec<u8>)>) -> String {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = match stream {
                Ok(stream) => stream,
                Err(_) => break,
            };
            let mut request = [0u8; 2048];
            let read = stream.read(&mut request).unwrap_or(0);
            let text = String::from_utf8_lossy(&request[..read]);
            let path = text.split_whitespace().nth(1).unwrap_or("/").to_string();
            let body = routes
                .iter()
                .find(|(route, _)| *route == path)
                .map(|(_, body)| body.clone());
            let response = match body {
                Some(body) => {
                    let mut head = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    )
                    .into_bytes();
                    head.extend_from_slice(&body);
                    head
                }
                None => b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    .to_vec(),
            };
            let _ = stream.write_all(&response);
            let _ = stream.flush();
        }
    });
    format!("http://127.0.0.1:{port}")
}

const MASTER: &str = "#EXTM3U\n\
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nlow.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720\nmid.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080\nhigh.m3u8\n";

#[test]
fn picks_the_quality_shown_in_the_player() {
    let picked = first_media_url(MASTER, "https://stream.test/master.m3u8", Some("720p")).unwrap();
    assert_eq!(picked, "https://stream.test/mid.m3u8");
}

#[test]
fn falls_back_to_highest_quality() {
    let picked = first_media_url(MASTER, "https://stream.test/master.m3u8", None).unwrap();
    assert_eq!(picked, "https://stream.test/high.m3u8");
}

#[test]
fn accepts_bitrate_labels() {
    let picked = first_media_url(MASTER, "https://stream.test/master.m3u8", Some("3000k")).unwrap();
    assert_eq!(picked, "https://stream.test/mid.m3u8");
}

#[test]
fn direct_file_sources_are_left_alone() {
    let picked = first_media_url("#EXTM3U\n#EXTINF:10,\nvideo.mp4\n", "https://stream.test/video.mp4", Some("720p")).unwrap();
    assert_eq!(picked, "https://stream.test/video.mp4");
}

#[test]
fn estimates_the_hls_size_from_bitrate_and_duration() {
    // Two 10 second segments at 3 Mbit/s are roughly 7.5 MB.
    let playlist = "#EXTM3U\n#EXTINF:10,\na.ts\n#EXTINF:10,\nb.ts\n";
    let estimate = estimate_hls_total(
        MASTER,
        "https://stream.test/master.m3u8",
        "https://stream.test/mid.m3u8",
        playlist,
    );
    assert_eq!(estimate, 3_000_000 / 8 * 20);
}

#[test]
fn hls_estimate_falls_back_when_the_bitrate_is_unknown() {
    let playlist = "#EXTM3U\n#EXTINF:6,\na.ts\n#EXTINF:6,\nb.ts\n";
    let estimate = estimate_hls_total(
        "#EXTM3U\n#EXTINF:6,\na.ts\n",
        "https://stream.test/video.m3u8",
        "https://stream.test/video.m3u8",
        playlist,
    );
    assert_eq!(estimate, 2 * (2_500_000 / 8));
}

#[tokio::test]
async fn an_hls_download_lands_as_one_video_and_one_playlist() {
    let first = vec![0x47u8; 188 * 10];
    let second = vec![0x47u8; 188 * 12];
    let playlist = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.000,\nseg0.ts\n#EXTINF:4.000,\nseg1.ts\n#EXT-X-ENDLIST\n";
    let base = serve(vec![
        ("/master.m3u8".to_string(), playlist.as_bytes().to_vec()),
        ("/seg0.ts".to_string(), first.clone()),
        ("/seg1.ts".to_string(), second.clone()),
    ]);

    let folder = std::env::temp_dir().join(format!("riftwatch-hls-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();

    let seen = std::cell::RefCell::new(Vec::<(u64, Option<u64>)>::new());
    let (playlist_path, size) = download_hls_to(
        &format!("{base}/master.m3u8"),
        &folder,
        "EP01-sub",
        None,
        &|downloaded, total, _status| seen.borrow_mut().push((downloaded, total)),
    )
    .await
    .unwrap();

    // The folder holds the video and its playlist - nothing else.
    let mut files: Vec<String> = std::fs::read_dir(&folder)
        .unwrap()
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .collect();
    files.sort();
    assert_eq!(files, vec!["EP01-sub.m3u8".to_string(), "EP01-sub.ts".to_string()]);

    // The video is the segments, joined.
    let video = std::fs::read(folder.join("EP01-sub.ts")).unwrap();
    let mut expected = first.clone();
    expected.extend_from_slice(&second);
    assert_eq!(video, expected);
    assert_eq!(size, expected.len() as u64);

    // The playlist points at the parts of that one file.
    let text = std::fs::read_to_string(&playlist_path).unwrap();
    assert!(text.contains(&format!("#EXT-X-BYTERANGE:{}@0\n", first.len())));
    assert!(text.contains(&format!(
        "#EXT-X-BYTERANGE:{}@{}\n",
        second.len(),
        first.len()
    )));
    assert!(text.contains("EP01-sub.ts\n"));

    // Progress climbs with the file and never claims to be finished early.
    let seen = seen.into_inner();
    assert!(seen.len() >= 2);
    assert!(seen.windows(2).all(|pair| pair[0].0 <= pair[1].0));
    // Only the last segment may reach the estimated total.
    let (before_last, total) = seen[seen.len() - 2];
    assert!(total.map(|total| before_last < total).unwrap_or(true));

    let _ = std::fs::remove_dir_all(&folder);
}

#[tokio::test]
async fn the_hls_total_is_never_smaller_than_the_downloaded_bytes() {
    // The first segments are much smaller than the rest. A denominator taken
    // from them would be far too small, which is how "177 MB of 164 MB" used
    // to show up.
    let mut routes: Vec<(String, Vec<u8>)> = Vec::new();
    let mut playlist = String::from("#EXTM3U\n#EXT-X-TARGETDURATION:4\n");
    let mut expected: Vec<u8> = Vec::new();
    for index in 0..8 {
        let size = if index < 3 { 188 * 2 } else { 188 * 10 };
        let bytes = vec![0x47u8; size];
        routes.push((format!("/seg{index}.ts"), bytes.clone()));
        playlist.push_str(&format!("#EXTINF:4.000,\nseg{index}.ts\n"));
        expected.extend_from_slice(&bytes);
    }
    playlist.push_str("#EXT-X-ENDLIST\n");
    routes.insert(0, ("/master.m3u8".to_string(), playlist.into_bytes()));
    let base = serve(routes);

    let folder = std::env::temp_dir().join(format!("riftwatch-hls-total-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();

    let seen = std::cell::RefCell::new(Vec::<(u64, Option<u64>)>::new());
    let (_, size) = download_hls_to(
        &format!("{base}/master.m3u8"),
        &folder,
        "EP01-sub",
        None,
        &|downloaded, total, _status| seen.borrow_mut().push((downloaded, total)),
    )
    .await
    .unwrap();

    assert_eq!(size, expected.len() as u64);
    let seen = seen.into_inner();
    assert!(seen.len() >= 8);
    for (downloaded, total) in &seen {
        if let Some(total) = total {
            assert!(
                total >= downloaded,
                "total {total} is below the downloaded {downloaded} bytes"
            );
        }
    }
    // The total shows up once enough segments have arrived and then stays put.
    let totals: Vec<u64> = seen.iter().filter_map(|(_, total)| *total).collect();
    assert!(!totals.is_empty());
    assert!(totals.windows(2).all(|pair| pair[0] <= pair[1]));

    let _ = std::fs::remove_dir_all(&folder);
}

#[tokio::test]
async fn the_hls_total_is_measured_from_the_stream_it_bitrate() {
    // Ten segments of four seconds, 40 KB each: the measured bitrate says the
    // whole episode is 400 KB, which is exactly what lands on disk.
    let mut routes: Vec<(String, Vec<u8>)> = Vec::new();
    let mut playlist = String::from("#EXTM3U\n#EXT-X-TARGETDURATION:4\n");
    let mut expected: Vec<u8> = Vec::new();
    for index in 0..10 {
        let bytes = vec![0x47u8; 40_000];
        routes.push((format!("/seg{index}.ts"), bytes.clone()));
        playlist.push_str(&format!("#EXTINF:4.000,\nseg{index}.ts\n"));
        expected.extend_from_slice(&bytes);
    }
    playlist.push_str("#EXT-X-ENDLIST\n");
    routes.insert(0, ("/master.m3u8".to_string(), playlist.into_bytes()));
    let base = serve(routes);

    let folder = std::env::temp_dir().join(format!("riftwatch-hls-bitrate-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();

    let seen = std::cell::RefCell::new(Vec::<(u64, Option<u64>)>::new());
    let (_, size) = download_hls_to(
        &format!("{base}/master.m3u8"),
        &folder,
        "EP01-sub",
        None,
        &|downloaded, total, _status| seen.borrow_mut().push((downloaded, total)),
    )
    .await
    .unwrap();

    assert_eq!(size, expected.len() as u64);
    let seen = seen.into_inner();
    // Nothing is reported before the measurement is worth anything.
    assert!(seen[0].1.is_none());
    // From then on the total is the real size of the episode...
    let total = seen[4].1.expect("a total after five segments");
    assert_eq!(total, expected.len() as u64);
    // ...and it never moves again.
    for (_, reported) in &seen[4..] {
        assert_eq!(*reported, Some(total));
    }

    let _ = std::fs::remove_dir_all(&folder);
}

#[tokio::test]
async fn an_fmp4_download_keeps_its_initialisation_segment() {
    let init = vec![0x00u8; 64];
    let segment = vec![0x47u8; 188 * 4];
    let playlist = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4.000,\nseg0.m4s\n#EXT-X-ENDLIST\n";
    let base = serve(vec![
        ("/master.m3u8".to_string(), playlist.as_bytes().to_vec()),
        ("/init.mp4".to_string(), init.clone()),
        ("/seg0.m4s".to_string(), segment.clone()),
    ]);

    let folder = std::env::temp_dir().join(format!("riftwatch-fmp4-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();

    let (playlist_path, size) = download_hls_to(
        &format!("{base}/master.m3u8"),
        &folder,
        "EP01-sub",
        None,
        &|_downloaded, _total, _status| {},
    )
    .await
    .unwrap();

    let text = std::fs::read_to_string(&playlist_path).unwrap();
    assert!(text.contains("#EXT-X-MAP:URI=\"EP01-sub-init.mp4\""));
    assert_eq!(std::fs::read(folder.join("EP01-sub-init.mp4")).unwrap(), init);
    assert_eq!(std::fs::read(folder.join("EP01-sub.mp4")).unwrap(), segment);
    assert_eq!(size, (init.len() + segment.len()) as u64);

    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn rsc_payloads_resolve_with_and_without_the_txt_suffix() {
    // Next's export-mode router appends `.txt` to the pathname itself before
    // requesting a Flight payload, while also sending `RSC: 1`.
    assert_eq!(rsc_candidates("/watchlist.txt"), vec!["watchlist.txt"]);
    assert_eq!(rsc_candidates("/index.txt"), vec!["index.txt"]);
    assert_eq!(rsc_candidates("/"), vec!["index.txt"]);
    // A bare route is accepted too, for other callers.
    assert_eq!(rsc_candidates("/watchlist"), vec!["watchlist.txt", "watchlist/index.txt"]);
}

#[test]
fn the_reported_total_stays_frozen_while_bytes_climb() {
    // The first real estimate freezes the denominator.
    let (bytes, total, frozen) = steady_progress(0, 0, 100, Some(400), "downloading");
    assert_eq!(bytes, 100);
    assert_eq!(total, Some(400));
    assert_eq!(frozen, 400);

    // Later, different estimates must not change the reported total, and bytes
    // never go backwards — so the percentage only ever climbs.
    let (bytes, total, frozen) = steady_progress(100, 400, 250, Some(900), "downloading");
    assert_eq!(bytes, 250);
    assert_eq!(total, Some(400));
    assert_eq!(frozen, 400);
    let (bytes, total, frozen) = steady_progress(250, 400, 220, Some(300), "downloading");
    assert_eq!(bytes, 250);
    assert_eq!(total, Some(400));
    assert_eq!(frozen, 400);

    // A terminal state reports the real size.
    let (bytes, total, frozen) = steady_progress(250, 400, 400, Some(400), "complete");
    assert_eq!(bytes, 400);
    assert_eq!(total, Some(400));
    assert_eq!(frozen, 400);
}

#[test]
fn the_reported_total_never_drops_below_the_bytes_on_disk() {
    // A size estimate can be smaller than what really arrives. Reporting it
    // anyway shows "177 MB of 164 MB" and a percentage over 100, so the
    // denominator follows the bytes up - and only ever up.
    let (bytes, total, frozen) = steady_progress(0, 0, 100, Some(50), "downloading");
    assert_eq!(bytes, 100);
    assert_eq!(total, Some(100));
    assert_eq!(frozen, 100);

    // Once the denominator had to grow it stays there.
    let (bytes, total, frozen) = steady_progress(100, 100, 180, Some(50), "downloading");
    assert_eq!(bytes, 180);
    assert_eq!(total, Some(180));
    assert_eq!(frozen, 180);
}

#[test]
fn an_unknown_total_stays_unknown() {
    // Without an estimate there is no denominator to report: showing the
    // bytes on disk as the total would read "1 MB of 1 MB" while the episode
    // is still downloading.
    let (bytes, total, frozen) = steady_progress(0, 0, 100, None, "downloading");
    assert_eq!(bytes, 100);
    assert_eq!(total, None);
    assert_eq!(frozen, 0);

    // The first real estimate starts the count.
    let (bytes, total, frozen) = steady_progress(100, 0, 250, Some(400), "downloading");
    assert_eq!(bytes, 250);
    assert_eq!(total, Some(400));
    assert_eq!(frozen, 400);
}

#[test]
fn the_local_playlist_points_at_byte_ranges() {
    let playlist = local_playlist(&LocalPlaylist {
        file_name: "EP13-dub.ts".to_string(),
        parts: vec![
            VideoPart { offset: 0, length: 459_848, duration: 4.0, discontinuity: false },
            VideoPart { offset: 459_848, length: 452_140, duration: 4.0, discontinuity: false },
        ],
        init_file: None,
        target_duration: 4,
        media_sequence: None,
    });

    assert!(playlist.starts_with("#EXTM3U\n#EXT-X-VERSION:4\n"));
    assert!(playlist.contains("#EXT-X-TARGETDURATION:4\n"));
    // Every entry names the byte range of one segment inside the single file.
    assert!(playlist.contains("#EXTINF:4.000,\n#EXT-X-BYTERANGE:459848@0\nEP13-dub.ts\n"));
    assert!(playlist.contains("#EXTINF:4.000,\n#EXT-X-BYTERANGE:452140@459848\nEP13-dub.ts\n"));
    assert!(playlist.ends_with("#EXT-X-ENDLIST\n"));
    // No segment files are referenced: the folder holds one video.
    assert!(!playlist.contains(".ts/"));
}

#[test]
fn an_fmp4_playlist_keeps_its_initialisation_segment() {
    let playlist = local_playlist(&LocalPlaylist {
        file_name: "EP13-dub.mp4".to_string(),
        parts: vec![VideoPart { offset: 0, length: 1024, duration: 4.0, discontinuity: false }],
        init_file: Some("EP13-dub-init.mp4".to_string()),
        target_duration: 4,
        media_sequence: Some("7".to_string()),
    });

    assert!(playlist.contains("#EXT-X-MEDIA-SEQUENCE:7\n"));
    assert!(playlist.contains("#EXT-X-MAP:URI=\"EP13-dub-init.mp4\"\n"));
}

#[test]
fn a_segment_without_a_duration_still_gets_one() {
    let playlist = local_playlist(&LocalPlaylist {
        file_name: "EP13-dub.ts".to_string(),
        parts: vec![VideoPart { offset: 0, length: 10, duration: 0.0, discontinuity: false }],
        init_file: None,
        target_duration: 0,
        media_sequence: None,
    });

    assert!(playlist.contains("#EXTINF:1.000,\n"));
    assert!(playlist.contains("#EXT-X-TARGETDURATION:1\n"));
}

#[test]
fn each_kind_lands_in_its_own_folder() {
    let root = std::env::temp_dir().join(format!("riftwatch-layout-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);

    let anime = title_folder(&root, &DownloadKind::Anime, "Attack on Titan", "attack-on-titan").unwrap();
    let movie = title_folder(&root, &DownloadKind::Movie, "Interstellar", "interstellar").unwrap();
    let tv = title_folder(&root, &DownloadKind::Tv, "Dark", "dark").unwrap();

    assert!(anime.starts_with(root.join("anime")));
    assert!(movie.starts_with(root.join("movies")));
    assert!(tv.starts_with(root.join("tv")));
    // The folder is named after the title alone: the database id is noise to
    // anyone looking at the downloads folder.
    assert_eq!(anime.file_name().unwrap(), "Attack on Titan");
    assert_eq!(movie.file_name().unwrap(), "Interstellar");
    assert_eq!(tv.file_name().unwrap(), "Dark");
    // Each title gets its own directory, and the folders really exist.
    assert!(anime.is_dir() && movie.is_dir() && tv.is_dir());

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn two_titles_with_the_same_name_get_their_own_folder() {
    let root = std::env::temp_dir().join(format!("riftwatch-collision-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);

    // A manifest that already points at "Fairy Tail" for another title.
    let manifest = DownloadManifest {
        version: 1,
        items: vec![DownloadEntry {
            id: "anime:fairy-tail-2009:0:1:sub".to_string(),
            kind: DownloadKind::Anime,
            title_id: "fairy-tail-2009".to_string(),
            title: "Fairy Tail".to_string(),
            poster: None,
            poster_url: None,
            season: None,
            episode: Some(1),
            episode_title: None,
            mode: Some("sub".to_string()),
            source: None,
            quality: None,
            path: root
                .join("anime")
                .join("Fairy Tail")
                .join("EP01-sub.m3u8")
                .to_string_lossy()
                .to_string(),
            size: 42,
            downloaded_at: 1,
            status: "complete".to_string(),
        }],
    };
    std::fs::create_dir_all(root.join("anime")).unwrap();
    std::fs::write(
        root.join("library.json"),
        serde_json::to_vec_pretty(&manifest).unwrap(),
    )
    .unwrap();

    let first = title_folder(&root, &DownloadKind::Anime, "Fairy Tail", "fairy-tail-2009").unwrap();
    let second = title_folder(&root, &DownloadKind::Anime, "Fairy Tail", "fairy-tail-2022").unwrap();

    // The title that owns the folder keeps it; the other one is kept apart so
    // their episodes cannot overwrite each other.
    assert_eq!(first.file_name().unwrap(), "Fairy Tail");
    assert_eq!(second.file_name().unwrap(), "Fairy Tail (2)");

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn safe_components_cannot_escape_a_folder() {
    // Path separators and shell metacharacters are replaced, so the result can
    // only ever be a single folder name.
    let cleaned = safe_component("../../Attack Titan?");
    assert!(!cleaned.contains('/'));
    assert!(!cleaned.contains('\\'));
    assert!(!cleaned.contains('?'));

    // A component that is only dots would still mean "parent directory", so it
    // is replaced outright.
    assert_eq!(safe_component(".."), "untitled");
    assert_eq!(safe_component("..."), "untitled");

    // Normal titles keep their readable shape.
    assert_eq!(safe_component("Attack on Titan"), "Attack on Titan");
    assert_eq!(safe_component("Frieren: Beyond Journey's End"), "Frieren_ Beyond Journey_s End");
}

#[test]
fn the_manifest_keeps_the_remote_poster_and_still_loads_old_files() {
    let entry = DownloadEntry {
        id: "anime:dark:0:1:sub".to_string(),
        kind: DownloadKind::Anime,
        title_id: "dark".to_string(),
        title: "Dark".to_string(),
        poster: Some("C:/downloads/posters/dark.jpg".to_string()),
        poster_url: Some("https://s4.anilist.co/cover/dark.jpg".to_string()),
        season: None,
        episode: Some(1),
        episode_title: None,
        mode: Some("sub".to_string()),
        source: None,
        quality: Some("1080p".to_string()),
        path: "C:/downloads/anime/Dark [dark]/EP01-sub.mp4".to_string(),
        size: 42,
        downloaded_at: 1,
        status: "complete".to_string(),
    };
    let manifest = DownloadManifest { version: 1, items: vec![entry] };
    let json = serde_json::to_string(&manifest).unwrap();
    let back: DownloadManifest = serde_json::from_str(&json).unwrap();
    assert_eq!(back.items[0].poster_url.as_deref(), Some("https://s4.anilist.co/cover/dark.jpg"));

    // Manifests written before the remote address was stored must still load.
    let old = r#"{"version":1,"items":[{"id":"anime:dark:0:1:sub","kind":"anime","titleId":"dark","title":"Dark","poster":null,"season":null,"episode":1,"episodeTitle":null,"mode":null,"source":null,"quality":null,"path":"p","size":1,"downloadedAt":1,"status":"complete"}]}"#;
    let back: DownloadManifest = serde_json::from_str(old).unwrap();
    assert_eq!(back.items[0].poster_url, None);
    assert_eq!(back.items[0].title, "Dark");
}
