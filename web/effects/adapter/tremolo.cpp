#include "Effects/tremolo.cpp"
#include "Synthesis/oscillator.cpp"
[[clang::no_destroy]] static daisysp::Tremolo fx;
static float samples[128];
extern "C" float *init(float rate,float a,float b,float c,float d) {
    fx.Init(rate); fx.SetFreq(a); fx.SetDepth(b); fx.SetWaveform(int(c));
    return samples;
}
extern "C" void process(unsigned count) {
    for(unsigned i=0;i<count && i<128;++i) {
        float x=samples[i];
        samples[i]=fx.Process(x);
    }
}
