// Copyright (c) 2026 Desktop Link contributors. MIT.
namespace DesktopLink {
    // Pointer release alone, keyboard/programmatic Click, drag-in and cancellation
    // never count as a positive local click. Used by the real native Start button.
    internal sealed class PointerClickGate {
        bool armed;
        public void Press(bool left,bool inside){armed=left&&inside;}
        public bool Release(bool left,bool inside){bool accepted=armed&&left&&inside;armed=false;return accepted;}
        public void Cancel(){armed=false;}
    }
}
