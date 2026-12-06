pub(super) const ANILIST_URL: &str = "https://graphql.anilist.co";

pub(super) const KITSU_MAP_URL: &str = "https://kitsu.io/api/edge/mappings";

pub(super) const KITSU_ANIME_URL: &str = "https://kitsu.io/api/edge/anime";

pub(super) const ANI_SEARCH_QUERY: &str = "query($search: String) { Page(perPage: 20) { media(search: $search, type: ANIME, isAdult: false) { id title { romaji english } coverImage { large } status } } }";

pub(super) const RELATIONS_QUERY: &str = r#"query($id: Int, $idMal: Int) {
  Media(id: $id, idMal: $idMal, type: ANIME) {
    relations { edges { relationType node { id type title { romaji english } coverImage { large } } } }
  }
}"#;

pub(super) const TRAILER_BY_ID_QUERY: &str = r#"query($id: Int) {
  Media(id: $id, type: ANIME) {
    trailer { id site }
    title { romaji english }
    startDate { year }
    format
  }
}"#;

pub(super) const TRAILER_BY_MAL_QUERY: &str = r#"query($idMal: Int) {
  Media(idMal: $idMal, type: ANIME) {
    trailer { id site }
    title { romaji english }
    startDate { year }
    format
  }
}"#;

pub(super) const TRAILER_SEARCH_QUERY: &str = r#"query($search: String) {
  Page(perPage: 10) {
    media(search: $search, type: ANIME, isAdult: false) {
      title { romaji english }
      startDate { year }
      format
      popularity
      trailer { id site }
    }
  }
}"#;

pub(super) const SCHEDULE_QUERY: &str = "query($idMal: Int) { Media(idMal: $idMal, type: ANIME) { status nextAiringEpisode { airingAt episode } } }";

pub(super) const EP_AIR_QUERY: &str =
    "query($idMal: Int) { Media(idMal: $idMal, type: ANIME) { airingSchedule(notYetAired: false, perPage: 50) { nodes { episode airingAt } } } }";

pub(super) const TRENDING_POPULAR_QUERY: &str = "query($sort: [MediaSort]) { Page(perPage: 20) { media(sort: $sort, type: ANIME, format_not: TV_SHORT) { id idMal title { romaji english native } coverImage { large } trending popularity averageScore description status genres } } }";

pub(super) const TOP_RATED_QUERY: &str = "query { Page(page: 1, perPage: 20) { media(sort: SCORE_DESC, type: ANIME, isAdult: false, format_not: TV_SHORT) { id idMal title { romaji english } coverImage { large } averageScore genres } } }";

pub(super) const UPCOMING_MEDIA_QUERY: &str = "query($start: Int, $end: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(type: ANIME, isAdult: false, status: NOT_YET_RELEASED, format_not: TV_SHORT, startDate_greater: $start, startDate_lesser: $end, sort: START_DATE) { idMal title { romaji english } coverImage { large } averageScore genres startDate { year month day } } } }";

pub(super) const HIDDEN_GEMS_QUERY: &str = "query { Page(page: 1, perPage: 20) { media(sort: SCORE_DESC, type: ANIME, isAdult: false, format_not: TV_SHORT, averageScore_greater: 75, popularity_lesser: 60000) { id idMal title { romaji english } coverImage { large } averageScore genres } } }";

pub(super) const SPOTLIGHT_QUERY: &str = "query { Page(page: 1, perPage: 10) { media(status: RELEASING, type: ANIME, isAdult: false, format_not: TV_SHORT, countryOfOrigin: \"JP\", sort: UPDATED_AT_DESC) { id idMal title { romaji english native } coverImage { large } trending popularity averageScore description status genres } } }";

pub(super) const AIRING_QUERY: &str = "query ($start: Int, $end: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) { airingAt episode media { idMal isAdult format title { romaji english } coverImage { large } averageScore genres } } } }";
