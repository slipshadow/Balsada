import { ALL_CATS, catSrc } from '../cats';

/** Grid of every cat. The picked one gets a ring. */
export function CatPicker({ value, onChange }: { value: string; onChange: (cat: string) => void }) {
  return (
    <div className="cat-picker" role="radiogroup" aria-label="Choose a cat">
      {ALL_CATS.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={i < 3 ? `${c} cat` : `Cat ${i - 2}`}
          className={`cat-picker__cat ${value === c ? 'is-on' : ''} cat-art--${c}`}
          onClick={() => onChange(c)}
        >
          <img src={catSrc(c)} alt="" loading="lazy" draggable={false} />
        </button>
      ))}
    </div>
  );
}
