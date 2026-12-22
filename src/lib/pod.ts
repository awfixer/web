export interface PodExhibit {
  label: string;
  title: string;
  body: string;
}

export interface PodRule {
  number: string;
  title: string;
  body: string;
}

export interface PodPlatform {
  name: string;
  state: string;
}

export interface PodSponsor {
  label: string;
  name: string;
  quote: string;
  attribution: string;
  body: string;
}

export interface PodTranscriptSection {
  heading?: string;
  paragraphs: readonly string[];
}

export interface PodEpisode {
  slug: string;
  number: string;
  kind: "trailer" | "episode";
  title: string;
  dek: string;
  tag: string;
  /** Only set when the length is known. Nothing is out yet, so nothing else has one. */
  runtime?: string;
  audioUrl?: string;
  about?: readonly string[];
  /** The paperwork the episode reads, listed before the episode exists. */
  docket?: readonly string[];
  transcript?: readonly PodTranscriptSection[];
}

const trailerEpisode: PodEpisode = {
  slug: "trailer",
  number: "00",
  kind: "trailer",
  title: "The trailer",
  dek: "Two minutes and eight seconds. The argument in one go.",
  tag: "trailer",
  runtime: "02:08",
  about: [
    "The trailer is the whole show in two minutes: one document, read out loud, and the person who signed it. No host introduction, no montage, no music. Those are policy, not budget.",
    "If two minutes is too long, the argument also fits in nine words. You already read them.",
  ],
};

const seasonEpisodes: readonly PodEpisode[] = [
  {
    slug: "nobody-read-the-clause",
    number: "01",
    kind: "episode",
    title: "Nobody read the clause. Everybody agreed to it.",
    dek: "A rental agreement that gave away rather more than the deposit.",
    tag: "contract",
    about: [
      "One residential lease, read from the first line to the signature. Somewhere around clause 9, the tenant stops having rights and starts having a landlord. We read it at speaking pace, and then again at the pace it was actually signed.",
    ],
    docket: [
      "One residential lease, ninety pages.",
      "Clause 9(b), the assignment clause.",
      "The signature page, four seconds of it.",
    ],
  },
  {
    slug: "signed-twice",
    number: "02",
    kind: "episode",
    title: "You can’t sue if you signed twice.",
    dek: "The waiver that survived a court, an appeal and a very bad week.",
    tag: "waiver",
    about: [
      "One activity waiver, signed twice, in two different moods. The second signature is the one that matters. A footnote in the court’s opinion is the reason this episode exists.",
    ],
    docket: [
      "One activity waiver, one page.",
      "The second signature.",
      "The court’s opinion, footnote three.",
    ],
  },
  {
    slug: "the-interview-was-the-evidence",
    number: "03",
    kind: "episode",
    title: "It was on tape. It was denied in writing.",
    dek: "One answer, played at half speed, next to the statement it contradicts.",
    tag: "transcript",
    about: [
      "Forty-one seconds of tape next to four hundred words of written denial. We play the tape at full speed, then at half. The statement holds its position the entire time, which is the joke and also the problem.",
    ],
    docket: [
      "One recording, forty-one seconds.",
      "One written statement, four hundred words.",
      "The half speed.",
    ],
  },
  {
    slug: "the-apology-had-a-lawyer",
    number: "04",
    kind: "episode",
    title: "The apology had a lawyer.",
    dek: "A full-page advertisement, a legal review, and the eleven words that survived both.",
    tag: "statement",
    about: [
      "An apology, drafted by a lawyer, revised by a lawyer, and approved by a lawyer. We read all three drafts out loud and count what survived. It comes to eleven words, and one of them is “regrettably”.",
    ],
    docket: [
      "One full-page advertisement.",
      "Two discarded drafts, invoiced.",
      "The eleven words.",
    ],
  },
  {
    slug: "the-right-to-remain-quiet",
    number: "05",
    kind: "episode",
    title: "Silence was billed by the hour. Everybody initialled the rate.",
    dek: "The rate card was attached to the employment agreement. Nobody negotiated it.",
    tag: "employment",
    about: [
      "An employment agreement with a schedule for silence. The schedule has an hourly rate, a minimum, and a page number. Everybody initialled it, which is the part we keep coming back to.",
    ],
    docket: [
      "One employment agreement.",
      "Schedule A, the rate card.",
      "The initials, all of them.",
    ],
  },
];

export const podEpisodes: readonly PodEpisode[] = [
  trailerEpisode,
  ...seasonEpisodes,
];

export const podShow = {
  wordmark: "the podcast",
  status: "a limited series",
  tagline: {
    before: "when you have ",
    redacted: "no rights,",
    after: "you can do no wrong.",
  },
  lede: "A show about the fine print: the contract, the waiver, the consent form, and the people who walked away clean because of it.",
  facts: ["season one", "ten episodes", "then it is done"],
  season: {
    number: 1,
    label: "season one",
    totalEpisodes: 10,
    commitment: "Ten parts, and then the series is over. There is no season two, on purpose.",
  },
  premise: {
    lead: "Every episode begins with a right. Then we find the paperwork that took it away.",
    paragraphs: [
      "Each week we read one of those documents out loud, in full, including the sentence that does the damage. Then we read the sentence again, slower. That is the whole format.",
      "The fine print is funny. That is not a defense of it; it is just true, and it is the reason the show exists.",
    ],
    quote: "“You agreed to it.” That was the whole trick.",
    byline: "The show is made by a party who is declared on another page:",
    whoLabel: "Who is acw",
    whoHref: "/who",
    exhibits: [
      {
        label: "[exhibit a]",
        title: "The clause",
        body: "Ninety pages, signed in four seconds, binding for the rest of your life.",
      },
      {
        label: "[exhibit b]",
        title: "The recording",
        body: "The room was miked. Nobody remembered. We did.",
      },
      {
        label: "[exhibit c]",
        title: "The statement",
        body: "Written by a lawyer, read by a spokesperson, contradicted by both.",
      },
    ] satisfies readonly PodExhibit[],
  },
  trailer: {
    lead: "Start with two minutes. Stop whenever you like.",
    body: "One clause, one signature, one itemized silence. That is the trailer, and it is also the show, which is a separate problem.",
    fine: "02:08 — audio not out yet",
  },
  method: {
    lead: "No reconstructions. No actors. No dramatic reenactment.",
    body: "Every episode is assembled from material that already exists: filings, transcripts, contracts, recordings, press releases and the occasional voicemail. We read them in full, play the tape, and let the words do the damage. Where something is unknown, we say it is unknown.",
    rules: [
      {
        number: "[i]",
        title: "On the record",
        body: "Court filings, published contracts and recordings made in public. Nothing whispered.",
      },
      {
        number: "[ii]",
        title: "Nothing embellished",
        body: "We invent nothing: not a character, not a line of dialogue, not a note of score.",
      },
      {
        number: "[iii]",
        title: "Corrections in full",
        body: "If we get something wrong, the correction opens the next episode and stays on this page. Corrections go to a@acw.rest, where a person reads them.",
      },
    ] satisfies readonly PodRule[],
    paperwork: [
      "Where a document is sealed, we say it is sealed. Where a name is redacted, we say who redacted it. Where a recording stops, we say when it stops.",
      "The show is made by acw and iResolved, LLC. It is edited in-house, fact-checked against the originals, and sponsored by exactly one party, declared below.",
    ],
  },
  updates: {
    lead: "Episodes go out the week they exist. The trailer goes first. That is the whole schedule.",
    body: "Email updates carry new episodes, transcripts, and corrections. There is no bonus feed, no members’ feed, and no video version.",
    fine: "One feed, one tier, and nothing to upgrade to.",
    platforms: [
      { name: "Apple Podcasts", state: "not yet" },
      { name: "Spotify", state: "not yet" },
      { name: "YouTube", state: "not yet" },
      { name: "RSS", state: "not yet" },
    ] satisfies readonly PodPlatform[],
    platformsNote:
      "Every platform opens the same feed. Pick one; we don’t mind which. When one of these becomes a link, it will be a real link.",
    subscribe: {
      body: "Email updates live on an acw account: one toggle under Notifications, low volume, off until you say otherwise.",
      buttonLabel: "Turn on pod emails",
      buttonHref: "/notifications",
      footnote: "This is an account notification, not a mailing list. We do not sell the list; there is barely a list.",
    },
  },
  sponsor: {
    label: "[sponsor]",
    name: "bill from rights",
    quote: "Rights are still in stock. All you have to do is come get them.",
    attribution: "— Bill",
    body: "Bill from Rights is the show’s only sponsor. This is the entire advertisement. It has run unchanged since before the show existed, and we have fact-checked the stock claim. It holds.",
  } satisfies PodSponsor,
  credits:
    "No photographs on these pages. Both figures are drawn in the same stylesheet as the words — a clause and a signature, which is what the show is about.",
} as const;

/** Release accounting: written counts planned episodes, released counts audible ones. */
export function podProgress(): {
  written: number;
  released: number;
  total: number;
} {
  const episodes = podEpisodes.filter((episode) => episode.kind === "episode");
  return {
    written: episodes.length,
    released: episodes.filter((episode) => episode.audioUrl).length,
    total: podShow.season.totalEpisodes,
  };
}

/** The visible card state. One source of truth so the page updates when audio lands. */
export function podEpisodeState(episode: PodEpisode): string {
  return episode.audioUrl ? "out now" : "not out yet";
}

export function getPodEpisode(slug: string): PodEpisode | undefined {
  return podEpisodes.find((episode) => episode.slug === slug);
}

export function podEpisodeNeighbours(slug: string): {
  previous?: PodEpisode;
  next?: PodEpisode;
} {
  const index = podEpisodes.findIndex((episode) => episode.slug === slug);
  if (index === -1) return {};
  return {
    previous: index > 0 ? podEpisodes[index - 1] : undefined,
    next: index < podEpisodes.length - 1 ? podEpisodes[index + 1] : undefined,
  };
}
