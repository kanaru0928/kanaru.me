type SpeakerDeckProps = {
  id: string;
  title?: string;
};

/**
 * Speaker Deckのスライドを埋め込むコンポーネント
 * idはSpeaker Deckの埋め込みコード（data-id）の値を指定する
 */
export function SpeakerDeck({ id, title = "Speaker Deck" }: SpeakerDeckProps) {
  return (
    <div className="not-prose my-4 aspect-video w-full overflow-hidden rounded-lg">
      <iframe
        src={`https://speakerdeck.com/player/${encodeURIComponent(id)}`}
        title={title}
        className="h-full w-full border-0"
        allowFullScreen
        loading="lazy"
      />
    </div>
  );
}
