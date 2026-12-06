// Tests for `title_score.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::{identity_rank, normalize};

#[test]
fn normalizes_latin_diacritics() {
    assert_eq!(normalize("Naruto Shippūden"), "naruto shippuden");
    assert_eq!(normalize("Pokémon"), "pokemon");
    assert_eq!(normalize("L'attaque des Titans"), "l attaque des titans");
}

// The series title is a prefix of the movie title, so the prefix branch
// used to accept it (rank 3) and the Quintuplets movie played TV S1E1.
#[test]
fn rejects_tv_entry_when_the_query_asks_for_the_movie() {
    assert_eq!(
        identity_rank(
            "The Quintessential Quintuplets Movie",
            "The Quintessential Quintuplets"
        ),
        -1
    );
    assert_eq!(
        identity_rank(
            "The Quintessential Quintuplets Movie",
            "The Quintessential Quintuplets 2"
        ),
        -1
    );
}

// The provider lists the film as "…: The Movie" — neither a prefix nor an
// exact match of our "… Movie", so it used to be dropped too.
#[test]
fn matches_a_movies_provider_naming_variant() {
    let rank = identity_rank(
        "The Quintessential Quintuplets Movie",
        "The Quintessential Quintuplets: The Movie",
    );
    assert!(rank >= 0, "movie candidate dropped, rank {rank}");
}

#[test]
fn keeps_series_and_season_matching_intact() {
    assert_eq!(
        identity_rank(
            "The Quintessential Quintuplets",
            "The Quintessential Quintuplets"
        ),
        0
    );
    assert_eq!(identity_rank("Naruto Shippuden", "Naruto Shippuden"), 0);
    assert_eq!(
        identity_rank("Naruto Season 2", "Naruto Season 3"),
        3,
        "a conflicting season must rank below a same-base match"
    );
    // A candidate that ADDS a format word is still the same work.
    assert!(identity_rank("Mugen Train", "Mugen Train the Movie") >= 0);
}
