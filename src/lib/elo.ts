export type MatchScore = 0 | 0.5 | 1;

export function expectedScore(rating: number, opponentRating: number): number {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

export function nextRating(rating: number, opponentRating: number, score: MatchScore, gamesPlayed: number): number {
  const kFactor = gamesPlayed < 30 ? 40 : 20;
  return Math.round(rating + kFactor * (score - expectedScore(rating, opponentRating)));
}

export function calculateRatingPair(
  firstRating: number,
  secondRating: number,
  firstGames: number,
  secondGames: number,
  result: "first" | "second" | "draw",
) {
  const firstScore: MatchScore = result === "draw" ? 0.5 : result === "first" ? 1 : 0;
  const secondScore: MatchScore = result === "draw" ? 0.5 : result === "second" ? 1 : 0;
  return {
    first: nextRating(firstRating, secondRating, firstScore, firstGames),
    second: nextRating(secondRating, firstRating, secondScore, secondGames),
  };
}
