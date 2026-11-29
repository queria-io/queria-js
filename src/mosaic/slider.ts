// Mosaic's slider, with its first value kept until the range comes from the data. Mosaic 0.35.1 sets the value
// before it asks for the column's minimum and maximum, so the browser fits it into 0 to 100 and the label shows that
// number. Remove this file once Mosaic keeps the value itself.
import { type MosaicClient, type Param, type Selection } from "@uwdata/mosaic-core";
import { Slider } from "@uwdata/mosaic-inputs";

type SliderOptions = ConstructorParameters<typeof Slider>[0] & { as?: Param<unknown> | Selection };

/** A number from a Param, or the one value of a Selection's clause ([[2020]] from a first value in params) */
const numberOf = (v: unknown): number | undefined => {
  const [only, ...rest] = [v].flat(2);
  return rest.length === 0 && typeof only === "number" ? only : undefined;
};

class KeptSlider extends Slider {
  readonly #value: unknown;

  constructor(options: SliderOptions = {}) {
    super(options);
    this.#value = options.value;
  }

  queryResult(data: Parameters<Slider["queryResult"]>[0]): this {
    super.queryResult(data);
    const value = numberOf(this.selection?.value) ?? numberOf(this.#value);
    if (value !== undefined) this.slider.value = String(value);
    this.curval.innerText = this.slider.value;
    return this;
  }
}

export const keptSlider = (coordinator: { connect(c: MosaicClient): unknown }, options: SliderOptions): HTMLElement => {
  const client = new KeptSlider(options);
  coordinator.connect(client);
  return client.element;
};
