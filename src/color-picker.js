// Colour popup of the viewer: iro.js wheel, filament presets, HEX/RGB inputs and an eyedropper.

const PRESETS = [
  ['White', '#FFFFFF'],
  ['Black', '#1E1E1E'],
  ['Slate Blue', '#5A657B'],
  ['Grey', '#757575'],
];

const $ = (id) => document.getElementById(id);

export class ColorPicker {
  constructor(onChange) {
    this.onChange = onChange;
    this.color = '#00AE42';
    this.widget = null;
    this.popup = $('color-palette-popup');
    this.button = $('custom-color-btn');
    this.inputs = { hex: $('color-hex-input'), rgb: ['r', 'g', 'b'].map((c) => $(`color-${c}-input`)) };

    this.button.addEventListener('click', () => this.toggle());
    document.addEventListener('click', (e) => {
      if (this.isOpen && !e.target.closest('.color-picker-wrapper')) this.close();
    });

    for (const [name, hex] of PRESETS) {
      const swatch = document.createElement('button');
      swatch.className = 'swatch-btn';
      swatch.title = name;
      swatch.setAttribute('aria-label', name);
      swatch.style.background = hex;
      swatch.addEventListener('click', () => this._pick(hex));
      $('preset-swatches').append(swatch);
    }

    this.inputs.hex.addEventListener('input', () => {
      const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(this.inputs.hex.value.trim());
      if (!match) return;
      const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join('') : match[1];
      this._pick(`#${digits}`);
    });
    this.inputs.rgb.forEach((input) => input.addEventListener('input', () => {
      const parts = this.inputs.rgb.map((i) => Math.min(255, Math.max(0, parseInt(i.value, 10) || 0)));
      this._pick(`#${parts.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    }));

    if ('EyeDropper' in window) {
      const eyedropper = $('eyedropper-btn');
      eyedropper.style.display = 'inline-flex';
      eyedropper.addEventListener('click', async () => {
        const result = await new EyeDropper().open().catch(() => null); // null: cancelled
        if (result) this._pick(result.sRGBHex);
      });
    }
  }

  get isOpen() { return !this.popup.classList.contains('hidden'); }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  open() {
    this.popup.classList.remove('hidden');
    this.button.classList.add('active');
    // iro measures its container, so it is created once the popup is visible
    if (!this.widget && window.iro) {
      this.widget = new iro.ColorPicker($('iro-color-picker'), {
        width: 150,
        color: this.color,
        borderWidth: 1,
        borderColor: '#444',
        layout: [{ component: iro.ui.Box }, { component: iro.ui.Slider, options: { sliderType: 'hue' } }],
      });
      this.widget.on('input:change', (color) => this._pick(color.hexString));
    }
    this.show(this.color);
  }

  close() {
    this.popup.classList.add('hidden');
    this.button.classList.remove('active');
  }

  /** Displays a colour without reporting a change. */
  show(hex) {
    this.color = hex.toUpperCase();
    $('current-color-swatch').style.background = hex;
    if (this.widget && this.widget.color.hexString.toUpperCase() !== this.color) this.widget.color.set(hex);
    if (document.activeElement !== this.inputs.hex) this.inputs.hex.value = this.color;
    this.inputs.rgb.forEach((input, i) => {
      if (document.activeElement !== input) input.value = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    });
  }

  _pick(hex) {
    this.show(hex);
    this.onChange(this.color);
  }
}
