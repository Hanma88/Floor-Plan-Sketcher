# Floor Plan Sketcher

A Windows app for drawing floor plans to scale, and for planning the inside of a camper van: where everything goes, whether it fits, how the wires and pipes run, and what it all weighs.

![The 3D view of a camper van with the roof and one side cut away, showing a fridge, sink, bed, wires and pipes, and how much everything weighs](docs/3d.png)

### [Download for Windows](../../releases/latest)

It's free, works without internet, and sends nothing anywhere. The van in the pictures is made up.

## What you can do with it

- **Draw to scale.** Walls, doors, windows, and boxes for cabinets, beds and appliances. Walls are measured automatically, in feet and inches.
- **See it from every side.** Plan, front, back, left, right, top and bottom, and in 3D, where you can fly around and walk through it with the keyboard like in a game.
- **Check that it fits.** A selected box shows how far it is from everything around it. Click a distance, type another one, and the box moves there.
- **Build inside a real vehicle.** Import a CAD model of it (a STEP file) and plan around its exact shape. Boxes that run into it turn red. Parts that you'll take out can be deleted or made transparent.
- **Plan the wiring.** 12 V, 48 V, 120 V, 240 V and solar, with the length of every wire and a suggested size and fuse.
- **Plan water and air.** Tanks, hot and cold water, drains that get their slope by themselves, vents and air ducts.
- **Keep an eye on the weight.** The total against what the vehicle may weigh, on each axle and from side to side.
- **Take it to the workshop.** PDFs and prints at an exact scale, and lists of everything: items, wires, pipe and fittings, weights.

![The plan of the same van, with the shower selected and its distance to the bed, the sink and the front](docs/plan.png)

![The left side of the van with its wires and pipes, and the lists of wiring and water next to it](docs/wiring.png)

## Installing it

It runs on Windows 10 and 11.

1. Get the newest `Floor-Plan-Sketcher-Setup` from the [download page](../../releases/latest) and open it.
2. Windows will probably say that it protected your PC, because the installer isn't signed. Click **More info**, then **Run anyway**. Your browser may also ask whether to keep the file.
3. That's all. It needs no administrator password. A newer version installs over the old one, and your plans stay.

On some Windows 11 PCs, Smart App Control is on. It blocks unsigned apps like this one completely, so it can't be installed there.

If you'd rather not run an installer from somebody you don't know: all of the code is here to read, and you can [build it yourself](#building-it-yourself).

## First steps

- **Look at the example.** Get `Camper-van.fplan` from the download page and open it with File → Open…. It's the van in the pictures.
- **Press F1 for the help.** It has a search, and it explains every setting by the name it has in the app.
- **Plan inside your own vehicle.** Use File → Import STEP… with a CAD model of it (`.stp` or `.step`). Very large files work too: several gigabytes take a few minutes, and about as much memory. Without a model, draw the walls yourself.

## Please read this

- **It's for planning only.** Wire sizes, fuses, drains, gallons and weights come from general tables and from what you type in, and they can be wrong. Have an electrician check the wiring before you buy or connect anything, and weigh the vehicle before a trip. There is no warranty.
- **Be careful with CAD files that you may not share.** Their shapes are in every plan that you save with them (`.fplan`), and PDFs and pictures show them. Don't post those here either, also not to show a problem. Describe it in words, or show it with the example.
- **What it can't do:** more than one floor, curved walls, boxes at an angle, and metric units.

Problems and ideas can go under [Issues](../../issues).

## Building it yourself

You need Windows, [Git](https://git-scm.com) and [Node.js](https://nodejs.org) (the LTS version). Get the code, then in its folder:

```
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app. Changes to the code show right away. |
| `npm start` | Starts the app the way it gets installed. |
| `npm run build` | Has to run before the next two. |
| `npm run test:desktop` | Runs all tests, in the real app with hidden windows. |
| `npm run example` | Makes the example and the pictures on this page again. |
| `npm run dist` | Makes the installer, in `release/`. |

## Changing it with Claude Code

This app was made with [Claude Code](https://claude.com/claude-code). If you'd like something to be different, open the folder in Claude Code and say what you want. [`CLAUDE.md`](CLAUDE.md) has the notes for that: what is where, how things work and why, and how to test them.

## License

[MIT](LICENSE): you may use it, change it and pass it on for free. The software by others in it has licenses of its own, listed in [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt).
