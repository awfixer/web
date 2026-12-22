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

export interface PodPoint {
  number: string;
  title: string;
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
  runtime: string;
  audioUrl?: string;
  about?: readonly string[];
  points?: readonly PodPoint[];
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
    "The trailer is the whole show in two minutes: one document, one recording, and the person who signed it. There is no host introduction, no montage of guests, and no music. If it works, you will know by the second page.",
    "When the audio lands, the transcript goes up with it, not a week later.",
  ],
  points: [
    {
      number: "[i]",
      title: "The clause.",
      body: "Read from the first line to the signature.",
    },
    {
      number: "[ii]",
      title: "The tape.",
      body: "A recording nobody remembered making.",
    },
    {
      number: "[iii]",
      title: "The silence.",
      body: "What it cost, per hour.",
    },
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
    runtime: "52 min",
  },
  {
    slug: "signed-twice",
    number: "02",
    kind: "episode",
    title: "You can’t sue if you signed twice.",
    dek: "The waiver that survived a court, an appeal and a very bad week.",
    tag: "waiver",
    runtime: "47 min",
  },
  {
    slug: "the-interview-was-the-evidence",
    number: "03",
    kind: "episode",
    title: "The interview was the evidence.",
    dek: "One answer, played at half speed, next to the statement it contradicts.",
    tag: "transcript",
    runtime: "58 min",
  },
  {
    slug: "the-apology-had-a-lawyer",
    number: "04",
    kind: "episode",
    title: "The apology had a lawyer.",
    dek: "A full-page advertisement, a legal review, and the eleven words that survived both.",
    tag: "statement",
    runtime: "44 min",
  },
  {
    slug: "the-right-to-remain-quiet",
    number: "05",
    kind: "episode",
    title: "The right to remain quiet was sold separately.",
    dek: "An employment contract that priced your silence by the hour.",
    tag: "employment",
    runtime: "49 min",
  },
];

export const podEpisodes: readonly PodEpisode[] = [
  trailerEpisode,
  ...seasonEpisodes,
];

export const podShow = {
  wordmark: "the podcast",
  status: "season one / in production",
  tagline: {
    before: "when you have ",
    redacted: "no rights,",
    after: "you can do no wrong.",
  },
  lede: "A show about the fine print: the contract, the waiver, the consent form, and the people who walked away clean because of it.",
  facts: ["season one", "10 episodes", "new every tuesday"],
  season: {
    number: 1,
    label: "season one",
    totalEpisodes: 10,
    note: "Ten episodes in season one. One lands every Tuesday until they run out.",
  },
  premise: {
    lead: "Every episode begins with a right. Then we find the paperwork that took it away.",
    paragraphs: [
      "The Podcast is about the fine print: the contract, the waiver, the terms, the disclaimer, the form you signed in four seconds in 2014. Each week we read one of those documents out loud, find the sentence that does the damage, and ask who agreed to it and why nobody ever asked them.",
      "One document, one recording, and the people on either side of it. That is the whole format.",
    ],
    quote: "“You agreed to it.” That was the whole trick.",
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
    body: "That is rather the point of the show. The trailer is the argument in one go: a contract, a signature, and a very expensive silence.",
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
        body: "If we get something wrong, the correction opens the next episode and stays on this page.",
      },
    ] satisfies readonly PodRule[],
    paperwork: [
      "Where a document is sealed, we say it is sealed. Where a name is redacted, we say who redacted it. Where a recording stops, we say when it stops.",
      "The show is made by iResolved, LLC. It is edited in-house, fact-checked against the originals, and released without a sponsor read.",
    ],
  },
  updates: {
    lead: "Season one arrives one episode a week, starting with the trailer.",
    body: "Email updates carry new episodes, transcripts, and corrections. There is no bonus feed, no members’ feed, and no video version.",
    fine: "One feed, one tier, and nothing to upgrade to.",
    upcomingPlatforms: ["Apple Podcasts", "Spotify", "YouTube", "RSS"],
  },
  credits:
    "Photographs: Shixart1985 (CC BY 2.0) / Ethan Long (CC BY-SA 2.0) / CIA document (public domain).",
} as const;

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
