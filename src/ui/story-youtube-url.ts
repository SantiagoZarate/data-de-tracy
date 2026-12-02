export function storyYoutubeUrl(videoId: string, startSeconds: number) {
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", videoId);
  url.searchParams.set("t", `${startSeconds}s`);
  return url.toString();
}
