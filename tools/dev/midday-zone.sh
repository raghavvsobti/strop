#!/usr/bin/env bash
# Prints a time zone where it is about one in the afternoon right now, for SEED_ZONE.
# Test runs then always find the demo shop open, whatever the clock on the machine says.
off=$(( 13 - 10#$(date -u +%H) ))
[ $off -gt 12 ] && off=$((off - 24)); [ $off -lt -11 ] && off=$((off + 24))
# POSIX names count the other way round: Etc/GMT-4 is four hours ahead.
if [ $off -eq 0 ]; then echo "Etc/GMT"; elif [ $off -gt 0 ]; then echo "Etc/GMT-$off"; else echo "Etc/GMT+$((-off))"; fi
