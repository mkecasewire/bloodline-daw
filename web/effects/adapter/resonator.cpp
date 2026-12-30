#include "PhysicalModeling/resonator.cpp"

[[clang::no_destroy]] static daisysp::Resonator fx;
static float samples[128];
extern "C" float *init(float rate,float a,float b,float c,float d) {
    fx.Init(0.125f,24,rate); fx.SetFreq(a); fx.SetStructure(b); fx.SetBrightness(c); fx.SetDamping(d);
    return samples;
}
extern "C" void process(unsigned count) {
    for(unsigned i=0;i<count && i<128;++i) {
        float x=samples[i];
        samples[i]=fx.Process(x);
    }
}
