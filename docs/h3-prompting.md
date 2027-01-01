# MiniMax H3 Dialogue & Burned-In Subtitles

MiniMax H3 generates video and native speech together. The goal is to keep spoken dialogue while preventing the model from painting blurry captions onto the frame.

There is no ComfyUI subtitle switch: the current workflow uses `BasicGuider` at `cfg=1`, so the positive prompt is the only control. Negative phrases such as `no subtitles` actually inject those tokens into the prompt, so Storyloom omits them.

## Why Quotes Cause Burned-In Text

H3 treats quotation marks as **on-screen text**. A line such as `大声问道：“啥？不是早就确定小棉袄了吗？”` often gets painted across the bottom of the shot. Those model-drawn characters are blurry at `960×544` and cannot be used as final captions.

## Dialogue Tag Format

Write spoken lines with H3 `<d>` dialogue tags, placing the speaker ID, action, and tone outside the tag:

```text
原野 (S1) 从困惑转为惊讶，大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d>
```

| Write this                                  | H3 reads it as                          |
| ------------------------------------------- | --------------------------------------- |
| `<d>[Chinese] 原话</d>`                     | spoken dialogue                         |
| `“原话”` / `"原话"` / long `「原话」`       | visible text in the picture             |
| short labels such as `「口福居」` on a sign | on-screen wording, only if it is a sign |

## Practical Rules

- Put exact spoken words inside `<d>[Chinese] ...</d>`. Do not wrap dialogue in quotes.
- Assign each speaking voice a stable speaker ID such as `(S1)`.
- Use quotes only for text that should visibly appear in the scene (e.g., a shop sign).
- Keep final captions in the shot `subtitle` field; stitch/export can burn or export SRT later.
- `resolveShot` automatically rewrites leftover quoted dialogue into `<d>` tags, adds a missing speaker ID, and wraps the shot in H3's `integrated_multimodal_description` / `overall_soundscape` / `non_diegetic_music` structure (`i2v` shots also receive the first-frame alignment line).
- After editing a dialogue prompt, regenerate that shot—existing MP4 files retain any previously burned-in text.
